import type { ApiError } from '../api/types';

/** Turns a resolver error into a plain cause, e.g. "the app isn't allowed to read workflows on this site", plus its code for Copy details. */
export function plainCause(err: ApiError): { code: string; cause: string } {
  const code = err.code;
  const n = Number(code);
  if (code === '401' || code === 'UNAUTHORIZED') return { code, cause: 'Jira didn’t accept the app’s sign-in' };
  if (code === '403' || code === 'FORBIDDEN') return { code, cause: 'the app isn’t allowed to read workflows on this site' };
  if (code === '404' || code === 'NOT_FOUND') return { code, cause: 'Jira couldn’t find this item or its workflow' };
  if (code === '429' || code === 'RATE_LIMITED') return { code, cause: 'Jira asked Unlatch to slow down, so try again in a minute' };
  if (n >= 500 && n < 600) return { code, cause: 'Jira had a problem on its side' };
  if (code === 'BRIDGE') return { code: 'no answer', cause: 'the app couldn’t reach Jira from this page' };
  const msg = err.message?.trim() || 'something went wrong';
  return { code, cause: msg.charAt(0).toLowerCase() + msg.slice(1).replace(/\.$/, '') };
}

/** The cause as a sentence for people; the status code stays in "Copy details". */
export function plainSentence(err: ApiError): string {
  const { cause } = plainCause(err);
  return cause.charAt(0).toUpperCase() + cause.slice(1) + '.';
}

export function detailsText(err: ApiError, where: string): string {
  return [`Unlatch error`, `Where: ${where}`, `Code: ${err.code}`, `Message: ${err.message}`, `Time: ${new Date().toISOString()}`].join('\n');
}

/** Copy text, falling back to a hidden textarea where the Clipboard API is blocked (iframes). */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}
