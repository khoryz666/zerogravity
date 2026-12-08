import path from 'node:path';

export type ToolExecutionPolicy =
  | 'always-proceed'
  | 'request-review'
  | 'strict'
  | 'proceed-in-sandbox';

export type AccessPolicy = 'allow' | 'ask' | 'deny';

export interface PermissionPolicyConfig {
  toolExecutionPolicy: ToolExecutionPolicy;
  nonWorkspaceFileAccess: AccessPolicy;
  internetAccess: AccessPolicy;
  commandAllowlist: string[];
  commandDenylist: string[];
  browserDomainAllowlist: string[];
}

export interface PermissionDecision {
  action: 'allow' | 'ask' | 'deny';
  reason: string;
}

export const DEFAULT_PERMISSION_POLICY: PermissionPolicyConfig = {
  toolExecutionPolicy: 'request-review',
  nonWorkspaceFileAccess: 'ask',
  internetAccess: 'ask',
  commandAllowlist: ['npm test', 'npm run typecheck', 'git status', 'git diff'],
  commandDenylist: ['rm -rf /', 'format ', 'del /s /q C:\\'],
  browserDomainAllowlist: ['localhost', '127.0.0.1'],
};

export class PermissionEngine {
  private globalPolicy: PermissionPolicyConfig;
  private projectOverrides: Partial<PermissionPolicyConfig>;

  constructor(
    globalPolicy: PermissionPolicyConfig = DEFAULT_PERMISSION_POLICY,
    projectOverrides: Partial<PermissionPolicyConfig> = {}
  ) {
    this.globalPolicy = { ...globalPolicy };
    this.projectOverrides = { ...projectOverrides };
  }

  getEffectivePolicy(): PermissionPolicyConfig {
    return {
      ...this.globalPolicy,
      ...this.projectOverrides,
    };
  }

  updateGlobal(patch: Partial<PermissionPolicyConfig>): void {
    this.globalPolicy = { ...this.globalPolicy, ...patch };
  }

  updateProjectOverride(patch: Partial<PermissionPolicyConfig>): void {
    this.projectOverrides = { ...this.projectOverrides, ...patch };
  }

  evaluateCommand(command: string): PermissionDecision {
    const policy = this.getEffectivePolicy();
    const trimmed = command.trim();

    for (const denied of policy.commandDenylist) {
      if (denied && trimmed.toLowerCase().includes(denied.toLowerCase())) {
        return {
          action: 'deny',
          reason: `Command matched denylist entry "${denied}".`,
        };
      }
    }

    for (const allowed of policy.commandAllowlist) {
      if (allowed && trimmed.toLowerCase().startsWith(allowed.toLowerCase())) {
        return {
          action: 'allow',
          reason: `Command matched allowlist prefix "${allowed}".`,
        };
      }
    }

    if (policy.toolExecutionPolicy === 'always-proceed') {
      return { action: 'allow', reason: 'Policy is always-proceed.' };
    }
    if (policy.toolExecutionPolicy === 'strict') {
      return { action: 'deny', reason: 'Policy is strict (only allowlisted commands permitted).' };
    }
    return {
      action: 'ask',
      reason: `Policy "${policy.toolExecutionPolicy}" requires review for non-allowlisted commands.`,
    };
  }

  evaluateFileAccess(targetPath: string, workspaceRoot: string): PermissionDecision {
    const policy = this.getEffectivePolicy();
    const resolvedTarget = path.resolve(targetPath);
    const resolvedRoot = path.resolve(workspaceRoot);
    const rel = path.relative(resolvedRoot, resolvedTarget);
    const insideWorkspace = rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));

    if (insideWorkspace) {
      return { action: 'allow', reason: 'Path is inside active workspace.' };
    }

    return {
      action: policy.nonWorkspaceFileAccess,
      reason: `Path "${targetPath}" is outside workspace root (${policy.nonWorkspaceFileAccess}).`,
    };
  }

  evaluateDomain(urlString: string): PermissionDecision {
    const policy = this.getEffectivePolicy();
    let host: string;
    try {
      host = new URL(urlString).hostname.toLowerCase();
    } catch {
      return { action: 'deny', reason: `Invalid URL "${urlString}".` };
    }

    if (policy.browserDomainAllowlist.some((d) => host === d.toLowerCase() || host.endsWith(`.${d.toLowerCase()}`))) {
      return { action: 'allow', reason: `Domain "${host}" is on browser allowlist.` };
    }

    return {
      action: policy.internetAccess,
      reason: `Domain "${host}" is not on browser allowlist (${policy.internetAccess}).`,
    };
  }
}
