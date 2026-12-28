import fs from 'node:fs/promises';
import path from 'node:path';

export type TChangeType = 'new' | 'fix' | 'security';

export interface IChange {
  type: TChangeType;
  html: string;
}

export interface IRelease {
  version: string;
  date: string;
  chrome?: string;
  notes: string[];
  changes: IChange[];
  url: string;
}

export interface IReleaseGroup {
  lead: IRelease;
  patches: IRelease[];
}

const RELEASES_URL = 'https://github.com/francescarpi/awesomeb/releases/tag';
const HEADING = /^## (\d+\.\d+\.\d+)(\S*) - (\d{4}-\d{2}-\d{2})$/;
const CHROME = /\bChrome\b.* to (\d+(?:\.\d+){3})\.?$/;
const SECURITY =
  /secur|sandbox|phishing|safe browsing|dangerous|invalid certificate|encrypt|injected|isolated process|run code|websites without asking|without permission|without the cookies permission|by accident|private tabs|internal pages, private|internal pages from navigating|passkeys letting|external application|local network|from reading other files|opening local files|names of your cameras|notarize|read the clipboard|sharing your screen/i;
const FIX =
  /^(fix|prevent|stop|handle|restore|preserve|guard|remove|ignore|keep(?! a\b)|clean up|avoid|harden|show the download button on the install page again)\b/i;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderCode(code: string): string {
  if (!/^(Cmd|Ctrl|Alt|Option|Shift)\+/.test(code)) return `<code>${code}</code>`;
  return code
    .split('+')
    .map((key) => `<kbd>${key}</kbd>`)
    .join('+');
}

function renderInline(text: string): string {
  return escapeHtml(text)
    .split(/(`[^`]+`)/)
    .map((part) =>
      part.startsWith('`')
        ? renderCode(part.slice(1, -1))
        : part
            .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
            .replace(/\*([^*]+)\*/g, '<em>$1</em>'),
    )
    .join('');
}

function classify(text: string): TChangeType {
  if (SECURITY.test(text)) return 'security';
  return FIX.test(text) ? 'fix' : 'new';
}

export function parseChangelog(markdown: string): IRelease[] {
  const releases: IRelease[] = [];
  let current: IRelease | null = null;

  for (const line of markdown.split(/\r?\n/)) {
    if (line.startsWith('## ')) {
      const match = HEADING.exec(line.trim());
      current = match
        ? {
            version: match[1],
            date: match[3],
            notes: [],
            changes: [],
            url: `${RELEASES_URL}/v${match[1]}${match[2]}`,
          }
        : null;
      if (current) releases.push(current);
      continue;
    }

    const text = line.trim();
    if (!current || !text) continue;

    if (!text.startsWith('- ')) {
      current.notes.push(renderInline(text));
      continue;
    }

    const change = text.slice(2);
    const chrome = CHROME.exec(change);
    if (chrome) current.chrome = chrome[1];
    else current.changes.push({ type: classify(change), html: renderInline(change) });
  }

  return releases;
}

export async function getReleases(): Promise<IRelease[]> {
  const releases = parseChangelog(await fs.readFile(path.resolve('../CHANGELOG.md'), 'utf-8'));
  if (!releases.length) throw new Error('No released versions found in CHANGELOG.md');
  return releases;
}

export function groupReleases(releases: IRelease[]): IReleaseGroup[] {
  const groups = new Map<string, IRelease[]>();
  for (const release of releases) {
    const minor = release.version.split('.').slice(0, 2).join('.');
    groups.set(minor, [...(groups.get(minor) ?? []), release]);
  }
  return [...groups.values()].map((group) => ({
    lead: group[group.length - 1],
    patches: group.slice(0, -1),
  }));
}
