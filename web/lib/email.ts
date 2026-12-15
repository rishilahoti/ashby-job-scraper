// Domain labels exclude dots, so there is only one way to match an address: no backtracking blow-up.
const EMAIL_REGEX = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;

// 254 is the longest valid address (RFC 5321).
export const isEmail = (email: string) => email.length <= 254 && EMAIL_REGEX.test(email);
