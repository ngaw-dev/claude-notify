#!/usr/bin/env node

import { promises as fs } from "fs";
import { tmpdir } from "os";
import { join, resolve, dirname } from "path";
import { spawn } from "child_process";

const fetchFn = globalThis.fetch;
if (typeof fetchFn !== "function") {
  console.error("This script requires Node.js 18+ with the global fetch API.");
  process.exit(1);
}

const DEFAULT_MODEL = "gemma3n:latest";
const DEFAULT_LANGUAGE = "en";
const OLLAMA_URL = "http://localhost:11434";
const GOOGLE_TTS_LIMIT = 200;
const USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36";

function buildTimeoutSignal(ms) {
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
    return AbortSignal.timeout(ms);
  }

  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}

function chunkText(input, limit = GOOGLE_TTS_LIMIT) {
  const sanitized = input.replace(/\s+/g, " ").trim();
  if (!sanitized) {
    return [];
  }

  const words = sanitized.split(" ");
  const chunks = [];
  let current = "";

  for (const word of words) {
    if (!current.length) {
      if (word.length <= limit) {
        current = word;
        continue;
      }

      for (let i = 0; i < word.length; i += limit) {
        chunks.push(word.slice(i, i + limit));
      }
      continue;
    }

    if (`${current} ${word}`.length <= limit) {
      current = `${current} ${word}`;
      continue;
    }

    chunks.push(current);
    if (word.length <= limit) {
      current = word;
    } else {
      for (let i = 0; i < word.length; i += limit) {
        const piece = word.slice(i, i + limit);
        if (piece.length === limit) {
          chunks.push(piece);
        } else {
          current = piece;
        }
      }
    }
  }

  if (current.length) {
    chunks.push(current);
  }

  return chunks;
}

function ensureMp3Extension(filename) {
  if (filename.toLowerCase().endsWith(".mp3")) {
    return filename;
  }
  return `${filename}.mp3`;
}

function showHelp() {
  console.log(`Quick Text-to-Speech (Node.js)

Usage:
  node quick-tts.js "Hello there"
  node quick-tts.js "Improve this" --enhance
  node quick-tts.js "Save me" --save custom-name.mp3 --no-play

Options:
  --enhance           Enhance text via Ollama before TTS
  --save <filename>   Save audio to a specific file (adds .mp3 if missing)
  --no-play           Do not play audio after generation
  --language <code>   Language code (default: en)
  --model <name>      Ollama model (default: gemma3n:latest)
  --slow              Use slower speech rate
  -h, --help          Show this help message
`);
}

function parseCli(argv) {
  if (!argv.length || argv.includes("--help") || argv.includes("-h")) {
    return { showHelp: true };
  }

  const [firstArg, ...rest] = argv;
  const text = firstArg ? firstArg.trim() : "";

  if (!text.length) {
    throw new Error("No text provided. Wrap the message in quotes.");
  }

  const options = {
    enhance: false,
    save: null,
    noPlay: false,
    language: DEFAULT_LANGUAGE,
    model: DEFAULT_MODEL,
    slow: false,
  };

  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];

    if (arg === "--enhance") {
      options.enhance = true;
      continue;
    }

    if (arg === "--save") {
      if (i + 1 >= rest.length) {
        throw new Error("Missing value for --save");
      }
      options.save = rest[i + 1];
      i += 1;
      continue;
    }

    if (arg.startsWith("--save=")) {
      options.save = arg.split("=", 2)[1];
      continue;
    }

    if (arg === "--no-play") {
      options.noPlay = true;
      continue;
    }

    if (arg === "--language") {
      if (i + 1 >= rest.length) {
        throw new Error("Missing value for --language");
      }
      options.language = rest[i + 1].toLowerCase();
      i += 1;
      continue;
    }

    if (arg.startsWith("--language=")) {
      options.language = arg.split("=", 2)[1].toLowerCase();
      continue;
    }

    if (arg === "--model") {
      if (i + 1 >= rest.length) {
        throw new Error("Missing value for --model");
      }
      options.model = rest[i + 1];
      i += 1;
      continue;
    }

    if (arg.startsWith("--model=")) {
      options.model = arg.split("=", 2)[1];
      continue;
    }

    if (arg === "--slow") {
      options.slow = true;
      continue;
    }

    throw new Error(`Unknown option: ${arg}`);
  }

  if (!options.language) {
    options.language = DEFAULT_LANGUAGE;
  }

  return { text, options };
}

async function runCommand(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: "inherit" });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`${command} exited with code ${code}`));
      }
    });
  });
}

class QuickTTS {
  constructor({ model = DEFAULT_MODEL, ollamaUrl = OLLAMA_URL } = {}) {
    this.model = model;
    this.ollamaUrl = ollamaUrl;
  }

  async checkOllama() {
    try {
      const response = await fetchFn(`${this.ollamaUrl}/api/tags`, {
        signal: buildTimeoutSignal(2000),
      });
      return response.ok;
    } catch {
      return false;
    }
  }

  async enhanceTextWithOllama(text) {
    try {
      const prompt = `Please improve this text for speech synthesis. Make it clear, natural, and concise with proper punctuation.

Original: "${text}"

Improved version:`;

      const payload = {
        model: this.model,
        prompt,
        stream: false,
        options: {
          temperature: 0.3,
          top_p: 0.9,
          max_tokens: 200,
        },
      };

      const response = await fetchFn(`${this.ollamaUrl}/api/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: buildTimeoutSignal(10000),
      });

      if (!response.ok) {
        return text;
      }

      const data = await response.json();
      const enhanced = (data.response || "").trim().replace(/^["']|["']$/g, "");
      return enhanced.length ? enhanced : text;
    } catch {
      return text;
    }
  }

  async fetchTtsChunk(chunk, language, slow) {
    const params = new URLSearchParams({
      ie: "UTF-8",
      tl: language,
      client: "tw-ob",
      q: chunk,
      textlen: String(chunk.length),
    });

    if (slow) {
      params.set("ttsspeed", "0.24");
    }

    const url = `https://translate.googleapis.com/translate_tts?${params.toString()}`;
    const response = await fetchFn(url, {
      headers: {
        "User-Agent": USER_AGENT,
        Referer: "https://translate.google.com/",
      },
      signal: buildTimeoutSignal(10000),
    });

    if (!response.ok) {
      throw new Error(`TTS request failed with status ${response.status}`);
    }

    const arrayBuffer = await response.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }

  async textToSpeech(text, { language = DEFAULT_LANGUAGE, slow = false } = {}) {
    const chunks = chunkText(text);
    if (!chunks.length) {
      throw new Error("Text is empty after trimming");
    }

    const buffers = [];
    for (const chunk of chunks) {
      // eslint-disable-next-line no-await-in-loop
      const audioChunk = await this.fetchTtsChunk(chunk, language, slow);
      buffers.push(audioChunk);
    }

    const audioBuffer = Buffer.concat(buffers);
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const tempFile = join(tmpdir(), `quick_tts_${timestamp}.mp3`);
    await fs.writeFile(tempFile, audioBuffer);
    return tempFile;
  }

  async playAudio(filePath) {
    const platform = process.platform;
    const attempts = [];

    if (platform === "darwin") {
      attempts.push(["afplay", filePath], ["ffplay", "-nodisp", "-autoexit", filePath]);
    } else if (platform === "win32") {
      attempts.push([
        "powershell",
        "-Command",
        `Start-Process -FilePath '${filePath.replace(/'/g, "''")}'`,
      ]);
    } else {
      attempts.push(["mpg123", filePath], ["aplay", filePath], ["ffplay", "-nodisp", "-autoexit", filePath]);
    }

    let lastError;
    for (const [command, ...args] of attempts) {
      try {
        // eslint-disable-next-line no-await-in-loop
        await runCommand(command, args);
        return;
      } catch (error) {
        lastError = error;
      }
    }

    if (lastError) {
      throw lastError;
    }
  }
}

async function ensureDirectory(filePath) {
  const dir = dirname(filePath);
  if (!dir || dir === "." || dir === "/") {
    return;
  }

  await fs.mkdir(dir, { recursive: true });
}

async function moveFile(source, destination) {
  try {
    await fs.rename(source, destination);
  } catch (error) {
    if (error.code === "EXDEV") {
      const data = await fs.readFile(source);
      await fs.writeFile(destination, data);
      await fs.unlink(source);
      return;
    }
    throw error;
  }
}

async function main() {
  let parsed;
  try {
    parsed = parseCli(process.argv.slice(2));
  } catch (error) {
    console.error(`Error: ${error.message}`);
    console.error("Use --help for usage information.");
    process.exit(1);
  }

  if (parsed.showHelp) {
    showHelp();
    return;
  }

  const { text, options } = parsed;
  const tts = new QuickTTS({ model: options.model });

  if (options.enhance) {
    const available = await tts.checkOllama();
    if (!available) {
      console.warn("Warning: Cannot reach Ollama. Continuing without enhancement.");
      options.enhance = false;
    }
  }

  let finalText = text;
  if (options.enhance) {
    console.log("Enhancing text with Ollama...");
    finalText = await tts.enhanceTextWithOllama(text);
    if (finalText !== text) {
      console.log(`Enhanced text: ${finalText}`);
    } else {
      console.log("Using original text (no change).");
    }
  }

  console.log("Generating speech...");
  let audioFile;
  try {
    audioFile = await tts.textToSpeech(finalText, {
      language: options.language,
      slow: options.slow,
    });
  } catch (error) {
    console.error(`Failed to generate audio: ${error.message}`);
    process.exit(1);
  }

  let finalAudioFile = audioFile;
  if (options.save) {
    const saveName = ensureMp3Extension(options.save.trim());
    const savePath = resolve(saveName);
    try {
      await ensureDirectory(savePath);
      await moveFile(audioFile, savePath);
      finalAudioFile = savePath;
      console.log(`Saved to ${savePath}`);
    } catch (error) {
      console.warn(`Could not save to ${saveName}: ${error.message}`);
      console.warn(`Using temporary file instead: ${audioFile}`);
    }
  }

  if (!options.noPlay) {
    console.log("Playing audio...");
    try {
      await tts.playAudio(finalAudioFile);
    } catch (error) {
      console.warn(`Unable to play audio automatically: ${error.message}`);
      console.warn(`Audio is available at ${finalAudioFile}`);
    }
  } else {
    console.log(`Audio generated at ${finalAudioFile}`);
  }

  if (!options.save && !options.noPlay) {
    await fs.unlink(audioFile).catch(() => {});
  }
}

main().catch((error) => {
  console.error(`Unexpected error: ${error.message}`);
  process.exit(1);
});
