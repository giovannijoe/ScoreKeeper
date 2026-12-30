// WP-5a (#74): an invitation code is hexadecimal, so removing every whitespace character on this device before preview and accept is
// safe. The Server trims only the space character (btrim), so a pasted newline, tab, non-breaking space or an internal space used to
// fail as "not valid for this email".
export const normalizeInvitationCode = (code: string): string => code.replace(/\s/gu, '');
