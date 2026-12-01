import { registerHooks } from 'node:module';

// Production TypeScript imports name their emitted .js files. During a source
// run, resolve those relative imports to .ts if the JavaScript file is absent.
registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if (error.code !== 'ERR_MODULE_NOT_FOUND' || !/^(?:\.\.?\/).+\.js$/.test(specifier)) throw error;
      return nextResolve(`${specifier.slice(0, -3)}.ts`, context);
    }
  },
});
