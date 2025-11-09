#!/usr/bin/env node

// Generate commit message using Ollama based on Claude's last message
import { execSync } from "child_process";
import { readFileSync, existsSync } from "fs";
import { join } from "path";
import { homedir } from "os";

const CLAUDE_LOG_PATH = join(homedir(), ".claude", "claude_logs.json");
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || "llama2";

function getLastClaudeMessage() {
  try {
    // Check for the main Claude config file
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
    if (!projectData || !projectData.history || projectData.history.length === 0) {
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

function getGitChanges() {
  try {
    const status = execSync("git status --porcelain", { encoding: "utf8" });
    const diff = execSync("git diff --cached --name-only", { encoding: "utf8" });
    return { status: status.trim(), diff: diff.trim() };
  } catch (error) {
    return { status: "", diff: "" };
  }
}

async function generateCommitMessageWithOllama(claudeMessage, gitChanges) {
  try {
    const prompt = `Based on this context, generate ONLY a git commit message (no extra text):

User request: ${claudeMessage}
Changes: ${gitChanges.status || "No staged changes"}

Format: type(description)
Examples:
- feat(add authentication)
- fix(api response handling)
- refactor(remove unused code)

Rules:
- Under 72 characters total
- Present tense, imperative mood
- No explanations, just the commit message

Commit message:`;

    const response = execSync(
      `curl -s -X POST http://localhost:11434/api/generate -d '${JSON.stringify({
        model: OLLAMA_MODEL,
        prompt: prompt,
        stream: false
      })}'`,
      { encoding: "utf8" }
    );

    const result = JSON.parse(response);
    if (!result.response) {
      return null;
    }

    // Extract just the first line that looks like a commit message
    const lines = result.response.trim().split('\n');
    for (const line of lines) {
      const cleanLine = line.trim();
      // Look for conventional commit format: type(description)
      if (/^(feat|fix|refactor|docs|style|chore|test|perf|build|ci|revert)(\(.+\))?: .+/.test(cleanLine)) {
        // Remove backticks and other formatting
        return cleanLine.replace(/^`+|`+$/g, '').trim();
      }
      // If no conventional format found, return the first meaningful line
      if (cleanLine.length > 0 && !cleanLine.toLowerCase().includes('here') && !cleanLine.toLowerCase().includes('commit message')) {
        // Remove backticks and other formatting
        return cleanLine.replace(/^`+|`+$/g, '').trim();
      }
    }

    // Remove backticks from fallback response too
    return result.response.trim().replace(/^`+|`+$/g, '').trim();
  } catch (error) {
    console.warn("Could not generate commit message with Ollama:", error.message);
    return null;
  }
}

async function main() {
  const claudeMessage = getLastClaudeMessage();

  if (!claudeMessage) {
    console.log("No Claude message found, falling back to default message");
    console.log("feat: automated commit");
    return;
  }

  const gitChanges = getGitChanges();
  const commitMessage = await generateCommitMessageWithOllama(claudeMessage, gitChanges);

  if (commitMessage) {
    console.log(commitMessage);
  } else {
    console.log("feat: automated commit");
  }
}

main().catch(console.error);