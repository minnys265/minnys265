// Builds assets/stats.svg and assets/top-langs.svg from the GitHub API.
// Run from the repo root:  node scripts/generate-cards.mjs   (needs the gh CLI, logged in)
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";

const USER = "minnys265";
const C = { bg: "#081A1D", title: "#FF3D7F", text: "#F2EFE6", icon: "#9FE7C9", muted: "#8AA3A6" };

const gql = (query, vars = {}) => {
  const args = ["api", "graphql", "-f", `query=${query}`];
  for (const [k, v] of Object.entries(vars)) args.push("-F", `${k}=${v}`);
  return JSON.parse(execFileSync("gh", args, { encoding: "utf8", maxBuffer: 64 << 20 })).data;
};

// Repos (owned, not forks), with languages and stars
let repos = [], cursor = null;
do {
  const d = gql(`query($login:String!,$after:String){user(login:$login){repositories(first:100,after:$after,ownerAffiliations:OWNER,isFork:false){
    pageInfo{hasNextPage endCursor} nodes{stargazerCount languages(first:20,orderBy:{field:SIZE,direction:DESC}){edges{size node{name color}}}}}}}`,
    cursor ? { login: USER, after: cursor } : { login: USER });
  const r = d.user.repositories;
  repos = repos.concat(r.nodes);
  cursor = r.pageInfo.hasNextPage ? r.pageInfo.endCursor : null;
} while (cursor);

// Contributions across all years since the account was created
const info = gql(`query($login:String!){user(login:$login){name createdAt contributionsCollection{contributionYears}
  pullRequests{totalCount} issues{totalCount}}}`, { login: USER }).user;
let commits = 0, contributions = 0;
for (const y of info.contributionsCollection.contributionYears) {
  const c = gql(`query($login:String!,$from:DateTime!,$to:DateTime!){user(login:$login){contributionsCollection(from:$from,to:$to){
    totalCommitContributions restrictedContributionsCount contributionCalendar{totalContributions}}}}`,
    { login: USER, from: `${y}-01-01T00:00:00Z`, to: `${y}-12-31T23:59:59Z` }).user.contributionsCollection;
  commits += c.totalCommitContributions + c.restrictedContributionsCount;
  contributions += c.contributionCalendar.totalContributions;
}

const stars = repos.reduce((s, r) => s + r.stargazerCount, 0);
const langs = {};
// TSQL is left out: database scripts in SQL_Homework are huge and would hide every other language.
const EXCLUDE = new Set(["TSQL"]);
for (const r of repos) for (const e of r.languages.edges) {
  if (EXCLUDE.has(e.node.name)) continue;
  const l = (langs[e.node.name] ??= { size: 0, color: e.node.color || C.muted });
  l.size += e.size;
}
const total = Object.values(langs).reduce((s, l) => s + l.size, 0);
const top = Object.entries(langs).sort((a, b) => b[1].size - a[1].size).slice(0, 8);

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const font = `font-family="Segoe UI, Ubuntu, Helvetica, Arial, sans-serif"`;
const frame = (w, h, title, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" ${font}>
<rect width="${w}" height="${h}" rx="10" fill="${C.bg}"/>
<text x="25" y="38" fill="${C.title}" font-size="18" font-weight="700">${esc(title)}</text>
${body}
</svg>
`;

// Stats card
const rows = [
  ["Total contributions", contributions],
  ["Total commits", commits],
  ["Public & private repos", repos.length],
  ["Pull requests", info.pullRequests.totalCount],
  ["Stars earned", stars],
];
const statsBody = rows.map(([k, v], i) => {
  const y = 72 + i * 26;
  return `<circle cx="31" cy="${y - 5}" r="4" fill="${C.icon}"/>
<text x="45" y="${y}" fill="${C.text}" font-size="14">${k}:</text>
<text x="300" y="${y}" fill="${C.text}" font-size="14" font-weight="700" text-anchor="end">${v.toLocaleString("en-US")}</text>`;
}).join("\n");
const today = new Date().toISOString().slice(0, 10);
const statsSvg = frame(340, 210, `${info.name || USER}'s GitHub Stats`,
  statsBody + `\n<text x="25" y="198" fill="${C.muted}" font-size="10">Updated ${today}</text>`);

// Top languages card (compact layout: bar + two-column legend)
let x = 25, bar = "";
const barW = 290;
for (const [, l] of top) {
  const w = Math.max(2, (l.size / total) * barW);
  bar += `<rect x="${x.toFixed(1)}" y="55" width="${w.toFixed(1)}" height="8" fill="${l.color}"/>`;
  x += w;
}
const legend = top.map(([name, l], i) => {
  const lx = 25 + (i % 2) * 150, ly = 92 + Math.floor(i / 2) * 24;
  return `<circle cx="${lx + 5}" cy="${ly - 4}" r="5" fill="${l.color}"/>
<text x="${lx + 16}" y="${ly}" fill="${C.text}" font-size="12">${esc(name)} ${((l.size / total) * 100).toFixed(1)}%</text>`;
}).join("\n");
const langH = 92 + Math.ceil(top.length / 2) * 24;
const langSvg = frame(340, Math.max(210, langH),
  "Most Used Languages",
  `<clipPath id="r"><rect x="25" y="55" width="${barW}" height="8" rx="4"/></clipPath><g clip-path="url(#r)">${bar}</g>\n${legend}`);

mkdirSync("assets", { recursive: true });
writeFileSync("assets/stats.svg", statsSvg);
writeFileSync("assets/top-langs.svg", langSvg);
console.log({ contributions, commits, repos: repos.length, stars, top: top.map(([n]) => n) });
