import type { APIRoute } from 'astro';
import { getReleases } from '../../scripts/changelog';

const escapeXml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const GET: APIRoute = async ({ site }) => {
  const page = new URL('/changelog/', site).href;
  const feed = new URL('/changelog.xml', site).href;

  const items = (await getReleases()).map(({ version, date, chrome, notes, changes }) => {
    const entries = changes.map(({ html }) => html);
    if (chrome) entries.push(`Chrome ${chrome}`);
    const content = [
      ...notes.map((note) => `<p>${note}</p>`),
      `<ul>${entries.map((entry) => `<li>${entry}</li>`).join('')}</ul>`,
    ].join('');
    const link = `${page}#${version}`;

    return `<item><title>AwesomeB ${version}</title><link>${link}</link><guid>${link}</guid><pubDate>${new Date(date).toUTCString()}</pubDate><description>${escapeXml(content)}</description></item>`;
  });

  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>AwesomeB changelog</title><link>${page}</link><atom:link href="${feed}" rel="self" type="application/rss+xml"/><description>What has changed in each version of AwesomeB.</description><language>en</language>${items.join('')}</channel></rss>`,
    { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' } },
  );
};
