import { app, dialog, type BrowserWindow, type SaveDialogOptions } from 'electron';
import { randomUUID } from 'crypto';
import fs from 'fs';
import path from 'path';

const MAX_SAVE_QUESTIONS = 10;
const temporaryPaths = new Set<string>();

let waiting = 0;
let queue: Promise<unknown> = Promise.resolve();

export function canAskWhereToSave(): boolean {
  return waiting < MAX_SAVE_QUESTIONS;
}

export function askWhereToSave(question: {
  window: BrowserWindow | null;
  options: () => SaveDialogOptions;
  isNeeded: () => boolean;
}): Promise<string | null> {
  waiting++;
  const answer = queue.then(async () => {
    try {
      return question.isNeeded() ? await showQuestion(question.window, question.options()) : null;
    } finally {
      waiting--;
    }
  });
  queue = answer.catch(() => null);
  return answer;
}

async function showQuestion(
  window: BrowserWindow | null,
  options: SaveDialogOptions,
): Promise<string | null> {
  if (window?.isDestroyed()) return null;

  if (!window) {
    const { canceled, filePath } = await dialog.showSaveDialog(options);
    return canceled || !filePath ? null : filePath;
  }

  let onClosed = () => {};
  const closed = new Promise<null>((resolve) => {
    onClosed = () => resolve(null);
    window.once('closed', onClosed);
  });
  const chosen = dialog
    .showSaveDialog(window, options)
    .then(({ canceled, filePath }) => (canceled || !filePath ? null : filePath));

  try {
    return await Promise.race([chosen, closed]);
  } finally {
    if (!window.isDestroyed()) window.removeListener('closed', onClosed);
  }
}

export function unusedPath(folder: string, fileName: string): string {
  const extension = path.extname(fileName);
  const name = path.basename(fileName, extension);
  let result = path.join(folder, fileName);
  for (let index = 1; fs.existsSync(result); index++) {
    result = path.join(folder, `${name} (${index})${extension}`);
  }
  return result;
}

export function createTemporaryPath(folder: string): string {
  if (temporaryPaths.size === 0) app.once('quit', removeTemporaryFiles);
  const result = path.join(folder, `${randomUUID()}.awdownload`);
  temporaryPaths.add(result);
  return result;
}

export async function moveTemporaryFile(from: string, to: string): Promise<void> {
  try {
    await fs.promises.rename(from, to);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error;
    await fs.promises.copyFile(from, to);
    await fs.promises.rm(from, { force: true });
  }
  temporaryPaths.delete(from);
}

export async function removeTemporaryFile(file: string): Promise<void> {
  await fs.promises.rm(file, { force: true });
  temporaryPaths.delete(file);
}

function removeTemporaryFiles() {
  for (const file of temporaryPaths) fs.rmSync(file, { force: true });
  temporaryPaths.clear();
}
