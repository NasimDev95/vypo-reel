// Loads prompts/<name>.md and fills {{vars}}.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./config.mjs";
import { renderPrompt } from "./llm.mjs";

export const prompt = (name, vars = {}) =>
  renderPrompt(readFileSync(join(ROOT, "prompts", name + ".md"), "utf8"), vars);
