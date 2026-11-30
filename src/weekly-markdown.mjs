import MarkdownIt from 'markdown-it';
import { safeRichLink } from './rich-text.mjs';

const markdown = new MarkdownIt({ html: false, breaks: true });
const validateLink = markdown.validateLink;
markdown.validateLink = url => Boolean(safeRichLink(url)) && validateLink(url);

// Weekly images use the report's attachment permissions. Markdown must not
// make the reader's browser request an image URL supplied by another user.
markdown.renderer.rules.image = (tokens, index) => markdown.utils.escapeHtml(inlineText(tokens[index].children));
for (const tag of ['th', 'td']) {
  markdown.renderer.rules[tag + '_open'] = (tokens, index) => {
    const alignment = /^text-align:(left|center|right)$/.exec(tokens[index].attrGet('style') ?? '')?.[1];
    return alignment ? `<${tag} class="weekly-md-align-${alignment}">` : `<${tag}>`;
  };
}

function inlineText(tokens = [], lineBreak = '\n') {
  return tokens.map(token => {
    if (['text', 'text_special', 'code_inline'].includes(token.type)) return token.content;
    if (token.type === 'softbreak' || token.type === 'hardbreak') return lineBreak;
    if (token.type === 'image') return inlineText(token.children, lineBreak);
    return '';
  }).join('');
}

export function renderWeeklyMarkdown(source) {
  return markdown.render(source ?? '');
}

export function weeklyMarkdownPlain(source) {
  return markdown.parse(source ?? '', {}).flatMap(token => {
    if (token.type === 'inline') return [inlineText(token.children)];
    if (token.type === 'code_block' || token.type === 'fence') return [token.content.trimEnd()];
    return [];
  }).join('\n').trim();
}

export function weeklyMarkdownTasks(source) {
  const tokens = markdown.parse(source, {});
  const parents = [];
  const tasks = [];
  for (const [index, token] of tokens.entries()) {
    if (token.nesting === -1) parents.pop();
    const parent = parents.at(-1);
    if (token.type === 'paragraph_open' && (!parent || parent.type === 'list_item_open') &&
        !parents.some(ancestor => ancestor.type === 'blockquote_open')) {
      const children = tokens[index + 1]?.children;
      // A list item can span several source lines; an ordinary paragraph
      // retains the existing one task per line behavior.
      const lines = parent ? [inlineText(children, ' ')] : inlineText(children).split('\n');
      tasks.push(...lines.map(line => line.trim().replace(/^\[[ xX]\]\s+/, '')).filter(Boolean));
    }
    if (token.nesting === 1) parents.push(token);
  }
  return tasks;
}
