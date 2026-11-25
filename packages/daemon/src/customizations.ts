import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { estimateTokens } from '@zerogravity/shared';

export interface RuleEntry {
  name: string;
  filePath: string;
  scope: 'global' | 'workspace';
  alwaysApply: boolean;
  globs: string[];
  body: string;
  estimatedTokens: number;
}

export interface SkillCatalogEntry {
  name: string;
  description: string;
  filePath: string;
  scope: 'global' | 'workspace';
}

function parseFrontmatter(raw: string): { meta: Record<string, string>; body: string } {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) return { meta: {}, body: raw.trim() };

  const meta: Record<string, string> = {};
  for (const line of match[1].split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx > 0) {
      const k = line.slice(0, idx).trim().toLowerCase();
      const v = line.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
      meta[k] = v;
    }
  }
  return { meta, body: match[2].trim() };
}

function globMatches(pattern: string, relPath: string): boolean {
  const normPath = relPath.replace(/\\/g, '/');
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*\//g, '<<GLOBSTAR_SLASH>>')
    .replace(/\*\*/g, '<<GLOBSTAR>>')
    .replace(/\*/g, '[^/]*')
    .replace(/<<GLOBSTAR_SLASH>>/g, '(?:.*/)?')
    .replace(/<<GLOBSTAR>>/g, '.*');
  return new RegExp(`^${escaped}$`, 'i').test(normPath);
}

function loadRulesFromDir(dir: string, scope: 'global' | 'workspace'): RuleEntry[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const rules: RuleEntry[] = [];

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
    const filePath = path.join(dir, entry.name);
    const raw = fs.readFileSync(filePath, 'utf8');
    const { meta, body } = parseFrontmatter(raw);
    const globs = meta.globs
      ? meta.globs.split(',').map((g) => g.trim()).filter(Boolean)
      : [];
    const alwaysApply = meta.alwaysapply === 'true' || globs.length === 0;

    rules.push({
      name: meta.name || entry.name.replace(/\.md$/i, ''),
      filePath,
      scope,
      alwaysApply,
      globs,
      body,
      estimatedTokens: estimateTokens(body),
    });
  }
  return rules;
}

function loadSkillsFromDir(dir: string, scope: 'global' | 'workspace'): SkillCatalogEntry[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const skills: SkillCatalogEntry[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const skillMd = path.join(dir, entry.name, 'SKILL.md');
    if (!fs.existsSync(skillMd)) continue;
    const raw = fs.readFileSync(skillMd, 'utf8');
    const { meta } = parseFrontmatter(raw);
    skills.push({
      name: meta.name || entry.name,
      description: meta.description || '(no description)',
      filePath: skillMd,
      scope,
    });
  }
  return skills;
}

/**
 * Discovers global (~/.zerogravity/) and workspace (.agents/) rules & skills.
 * Enforces token minimalism: rules load conditionally by file glob, and skills
 * are exposed only as a 1-line catalog until explicitly requested.
 */
export class CustomizationsLoader {
  private readonly workspaceRoot: string;
  private readonly globalRoot: string;

  constructor(workspaceRoot: string, globalRoot?: string) {
    this.workspaceRoot = path.resolve(workspaceRoot);
    this.globalRoot = globalRoot ?? path.join(os.homedir(), '.zerogravity');
  }

  listAllRules(): RuleEntry[] {
    return [
      ...loadRulesFromDir(path.join(this.globalRoot, 'rules'), 'global'),
      ...loadRulesFromDir(path.join(this.workspaceRoot, '.agents', 'rules'), 'workspace'),
    ];
  }

  listSkillCatalog(): SkillCatalogEntry[] {
    return [
      ...loadSkillsFromDir(path.join(this.globalRoot, 'skills'), 'global'),
      ...loadSkillsFromDir(path.join(this.workspaceRoot, '.agents', 'skills'), 'workspace'),
    ];
  }

  /**
   * Returns only rules matching the active files (plus alwaysApply rules),
   * along with tokens saved by skipping non-matching rules.
   */
  selectApplicableRules(activeFiles: string[]): {
    selected: RuleEntry[];
    skippedCount: number;
    tokensSaved: number;
  } {
    const all = this.listAllRules();
    const selected: RuleEntry[] = [];
    let skippedCount = 0;
    let tokensSaved = 0;

    for (const rule of all) {
      const matches =
        rule.alwaysApply ||
        activeFiles.some((f) => rule.globs.some((g) => globMatches(g, f)));
      if (matches) {
        selected.push(rule);
      } else {
        skippedCount++;
        tokensSaved += rule.estimatedTokens;
      }
    }

    return { selected, skippedCount, tokensSaved };
  }

  formatSkillCatalogBlock(): string {
    const skills = this.listSkillCatalog();
    if (skills.length === 0) return '';
    const rows = skills.map((s) => `- ${s.name}: ${s.description} (${s.filePath})`);
    return `[SKILLS CATALOG — load SKILL.md only when relevant]\n${rows.join('\n')}`;
  }
}
