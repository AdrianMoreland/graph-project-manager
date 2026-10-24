/** Colour and type tokens: the editorial light skin (white-smoke paper, jet-black ink, one accent). */
export const COLOR = {
  paper: '#f5f5f5',
  paper2: '#ececec',
  white: '#ffffff',
  ink: '#2d3142',
  muted: '#4f5d75',
  soft: '#7a8399',
  rule: 'rgba(45,49,66,0.12)',
  ruleSolid: '#bfc0c0',
  accent: '#eb6c36',
  accentTint: 'rgba(235,108,54,0.08)',
  link: '#2e5aa8',
} as const;

export const FONT_LINK =
  'https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Geist:wght@400;500;600&family=Geist+Mono:wght@400;500;600&display=swap';

export const SANS = "'Geist', system-ui, -apple-system, 'Segoe UI', sans-serif";
export const MONO = "'Geist Mono', ui-monospace, 'SFMono-Regular', Consolas, monospace";
export const SERIF = "'Instrument Serif', Georgia, 'Times New Roman', serif";

export const PAGE_CSS = `
:root { color-scheme: light; }
* { box-sizing: border-box; }
body { margin: 0; background: ${COLOR.paper}; color: ${COLOR.ink}; font: 15px/1.55 ${SANS}; }
main { max-width: 64rem; margin: 0 auto; padding: 32px 16px 64px; }
a { color: ${COLOR.link}; }
code, pre, .mono { font-family: ${MONO}; }
.eyebrow { font: 500 11px ${MONO}; letter-spacing: 0.18em; text-transform: uppercase; color: ${COLOR.muted}; margin: 0 0 8px; }
h1 { font: 400 2.4rem/1.1 ${SERIF}; margin: 0 0 8px; }
h2 { font: 400 1.75rem/1.2 ${SERIF}; margin: 48px 0 12px; padding-top: 8px; border-top: 1px solid ${COLOR.rule}; }
h3 { font: 600 1rem/1.3 ${SANS}; margin: 0 0 6px; }
h4 { font: 500 11px ${MONO}; letter-spacing: 0.14em; text-transform: uppercase; color: ${COLOR.muted}; margin: 16px 0 6px; }
.meta { color: ${COLOR.muted}; font: 400 12px ${MONO}; margin: 0 0 20px; }
nav.jump { display: flex; flex-wrap: wrap; gap: 4px 20px; margin: 0 0 8px; font: 500 12px ${MONO}; letter-spacing: 0.06em; }
.cards { display: grid; grid-template-columns: 1.1fr 1fr 0.9fr; gap: 12px; margin: 16px 0; }
.card { background: ${COLOR.white}; border: 1px solid ${COLOR.rule}; border-radius: 6px; padding: 12px 14px; }
.card .n { font: 400 2rem/1 ${SERIF}; }
.card .l { font: 500 11px ${MONO}; letter-spacing: 0.1em; text-transform: uppercase; color: ${COLOR.muted}; }
.note { color: ${COLOR.muted}; font-size: 13px; }
.callout { border-left: 3px solid ${COLOR.accent}; background: ${COLOR.accentTint}; padding: 8px 12px; border-radius: 0 6px 6px 0; }
.diagram { overflow-x: auto; background: ${COLOR.paper}; border: 1px solid ${COLOR.rule}; border-radius: 6px; margin: 12px 0; }
.diagram svg { display: block; }
.finding { background: ${COLOR.white}; border: 1px solid ${COLOR.rule}; border-radius: 6px; padding: 14px 16px; margin: 16px 0; }
.finding header { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; }
.tag { font: 600 10px ${MONO}; letter-spacing: 0.1em; padding: 1px 6px; border-radius: 2px; border: 1px solid ${COLOR.ink}; }
.tag.error { color: ${COLOR.ink}; background: ${COLOR.paper2}; }
.tag.warning { border-style: dashed; color: ${COLOR.muted}; border-color: ${COLOR.muted}; }
.tag.life { border-color: ${COLOR.accent}; color: ${COLOR.ink}; background: ${COLOR.accentTint}; }
.rule-id { font: 400 12px ${MONO}; color: ${COLOR.muted}; }
ol.evidence { padding-left: 1.2rem; margin: 6px 0; }
ol.evidence li { margin: 0 0 10px; }
.where { font: 500 12px ${MONO}; }
pre.src { margin: 4px 0 0; padding: 6px 0; background: ${COLOR.paper}; border: 1px solid ${COLOR.rule}; border-radius: 4px; overflow-x: auto; font-size: 12px; line-height: 1.5; }
pre.src span { display: block; padding: 0 10px; white-space: pre; }
pre.src span.hit { background: ${COLOR.accentTint}; box-shadow: inset 3px 0 0 ${COLOR.accent}; }
pre.src span i { font-style: normal; color: ${COLOR.soft}; display: inline-block; width: 3.2ch; margin-right: 1ch; text-align: right; }
.warnline { font-size: 12px; color: ${COLOR.muted}; margin: 2px 0 0; }
table { border-collapse: collapse; width: 100%; font-size: 13px; }
th, td { text-align: left; padding: 4px 10px 4px 0; border-bottom: 1px solid ${COLOR.rule}; vertical-align: top; }
th { font: 500 11px ${MONO}; letter-spacing: 0.1em; text-transform: uppercase; color: ${COLOR.muted}; }
html { background: ${COLOR.paper}; }
.dark-mode { position: absolute; opacity: 0; pointer-events: none; }
.dark-toggle { float: right; font: 500 11px ${MONO}; letter-spacing: 0.1em; text-transform: uppercase; background: ${COLOR.white}; color: ${COLOR.ink}; border: 1px solid ${COLOR.ruleSolid}; border-radius: 6px; padding: 5px 10px; cursor: pointer; user-select: none; }
.dark-mode:focus-visible + .dark-toggle { outline: 2px solid ${COLOR.link}; outline-offset: 2px; }
.dark-mode:checked + .dark-toggle .to-dark, .dark-mode:not(:checked) + .dark-toggle .to-light { display: none; }
html:has(.dark-mode:checked) { filter: invert(0.92) hue-rotate(180deg); }
.crud-wrap { padding: 8px; }
.crud { width: auto; border-collapse: collapse; font: 500 11px ${MONO}; }
.crud th, .crud td { border: 1px solid ${COLOR.rule}; padding: 3px 6px; text-align: center; }
.crud th[scope=row] { text-align: left; white-space: nowrap; font: 500 12px ${SANS}; text-transform: none; letter-spacing: 0; color: ${COLOR.ink}; }
.crud th.col { writing-mode: vertical-rl; white-space: nowrap; text-align: left; vertical-align: bottom; padding: 6px 3px; }
.crud td.r { background: rgba(45,49,66,0.08); }
.crud td.w { background: rgba(235,108,54,0.24); }
.verb { font: 600 11px ${MONO}; letter-spacing: 0.04em; }
input.root-links:not(:checked) ~ .diagram .root-link { display: none; }
.root-switch { margin: 8px 0; font-size: 13px; cursor: pointer; }
details > summary { cursor: pointer; font-weight: 500; }
footer { margin-top: 56px; padding-top: 12px; border-top: 1px solid ${COLOR.rule}; color: ${COLOR.muted}; font: 400 12px ${MONO}; }
@media (max-width: 640px) { .cards { grid-template-columns: 1fr; } h1 { font-size: 1.9rem; } }
@media print { html { filter: none !important; } .dark-toggle { display: none; } body { background: #fff; } .diagram { break-inside: avoid; } .finding { break-inside: avoid; } }
`;
