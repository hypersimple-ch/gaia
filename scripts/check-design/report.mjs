// The output shared by the design checks: their options, one French line per finding, a workflow warning in
// GitHub Actions, a count per rule and the exit status.

// A check that cannot run stops in every mode, rather than pass as « no finding ».
export function stop(name, message) {
  console.error(`${name} impossible : ${message}`);
  process.exit(2);
}

// The command line of a check: its flags (`--strict`, unless it names its own, in `flags`), the options with
// a value it names (`--name=value`, in `values`), repeatable options (`--name=value`, in `repeated`), and
// its operands.
export function readOptions(name, usage, options = process.argv.slice(2), valued = [], flags = ['strict'], repeatable = []) {
  const value = (option) => valued.find((key) => option.startsWith(`--${key}=`));
  const repeat = (option) => repeatable.find((key) => option.startsWith(`--${key}=`));
  const flag = (option) => flags.find((key) => option === `--${key}`);
  const unknown = options.filter((option) => option.startsWith('-') && !flag(option) && !value(option) && !repeat(option));
  if (unknown.length) stop(name, `option inconnue ${unknown.join(', ')}. Usage : ${usage}`);
  const values = Object.fromEntries(options.filter(value).map((option) => [value(option), option.slice(value(option).length + 3)]));
  const repeated = Object.fromEntries(repeatable.map((key) => [key, []]));
  for (const option of options) {
    const key = repeat(option);
    if (key) repeated[key].push(option.slice(key.length + 3));
  }
  const given = Object.fromEntries(flags.map((key) => [key, options.includes(`--${key}`)]));
  return { strict: given.strict ?? false, given, values, repeated, operands: options.filter((option) => !option.startsWith('-')) };
}

// Workflow commands escape their data and, more strictly, their properties.
const escapeData = (value) => value.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
const escapeProperty = (value) => escapeData(value).replaceAll(':', '%3A').replaceAll(',', '%2C');

// Prints the findings of a check, each with the place it was found (`where`), its rule and its message. A
// finding with a file and a line is annotated there on the pull request; a finding without a source line
// (a rendered screen) carries its place in the annotation. Findings only fail the check with --strict: there
// they are errors, warnings otherwise.
export function report(name, findings, { strict, title }) {
  const inGitHubActions = process.env.GITHUB_ACTIONS === 'true';
  const level = strict ? 'error' : 'warning';
  for (const { where, rule, message, file, line } of findings) {
    console.log(`${where} [${rule}] ${message}`);
    if (inGitHubActions) {
      const source = file === undefined ? '' : `file=${escapeProperty(file)},line=${line},`;
      const text = file === undefined ? `${where} ${message}` : message;
      console.log(`::${level} ${source}title=${escapeProperty(`${title} : ${rule}`)}::${escapeData(text)}`);
    }
  }

  if (findings.length === 0) {
    console.log(`${name} : aucun écart.`);
  } else {
    const counts = Map.groupBy(findings, (finding) => finding.rule);
    console.log(`\n${name} : ${findings.length} écart${findings.length > 1 ? 's' : ''}.`);
    for (const [rule, list] of counts) console.log(`  ${rule} : ${list.length}`);
  }
  if (strict && findings.length) process.exitCode = 1;
}
