# Harness adoption indicators — 2026-11-13

Primary GitHub repository API queried with authenticated `gh api repos/{owner}/{repo}`. These are interest/contribution proxies, **not production deployments, active users, commercial success or quality measures**. Repository age, scope and sponsor visibility differ. No npm/PyPI download or customer counts established.

| Repository | Stars observed | Forks observed | Created |
|---|---:|---:|---|
| [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) | 280378 | 34582 | 2026-08-13 |
| [pi, canonical redirected repository](https://github.com/earendil-works/pi) | 121843 | 15710 | 2025-08-09 |
| [LangGraph](https://github.com/langchain-ai/langgraph) | 44908 | 7744 | 2023-08-09 |
| [Deep Agents Python repository](https://github.com/langchain-ai/deepagents) | 31264 | 4419 | 2025-07-27 |
| [OpenAI Agents Python repository](https://github.com/openai/openai-agents-python) | 30651 | 5049 | 2025-03-11 |
| [Mastra](https://github.com/mastra-ai/mastra) | 29505 | 3095 | 2024-08-06 |

Do not add LangGraph and Deep Agents counts: audiences overlap and one is a lower-level framework. Python repository counts exclude separate JS repositories, not a total ecosystem comparison. All six repositories had recent pushes in the observed API responses; this is activity, not a maintenance SLA.

Fit recommendation is separate: Deep Agents is a strong first candidate for the required ready generalist harness with compaction, configurable providers, MCP and durable human interruptions. pi and DeepSeek are strong runtime/plugin alternatives with documented integration limits; Mastra offers continuity with Hypermail. No selection or performance superiority follows from this table.
