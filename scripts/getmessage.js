// Generate commit message using Ollama based on Claude's last message
import { execSync } from "child_process";
import { readFileSync, existsSync } from "fs";
import { join } from "path";
import { homedir, tmpdir } from "os";

const CLAUDE_LOG_PATH = join(homedir(), ".claude", "claude_logs.json");
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || "llama2";

function getLastClaudeMessage() {
  try {
    // First, try to read from the temp file (current session message)
    const tempFile = join(tmpdir(), "claude-last-message.txt");
    if (existsSync(tempFile)) {
      const message = readFileSync(tempFile, "utf8").trim();
      if (message) {
        return message;
      }
    }

    // Fallback: Check for the main Claude config file (previous session)
    const claudeConfigPath = join(homedir(), ".claude.json");
    if (!existsSync(claudeConfigPath)) {
      return null;
    }

    const configContent = readFileSync(claudeConfigPath, "utf8");
    const config = JSON.parse(configContent);

    // Get current working directory to match project path
    const currentDir = process.cwd();

    // Find the current project in the config
    const projectData = config.projects[currentDir];
    if (
      !projectData ||
      !projectData.history ||
      projectData.history.length === 0
    ) {
      return null;
    }

    // Get the most recent user input (display message)
    const lastEntry = projectData.history[projectData.history.length - 1];
    return lastEntry.display || null;
  } catch (error) {
    console.warn("Could not read Claude logs:", error.message);
    return null;
  }
}
