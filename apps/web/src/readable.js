/** An error's own message when it is one for players; the ones of browsers, the server and parsers are not. */
export const readable = (error, fallback) => (/\p{Script=Han}/u.test(error?.message || '') ? error.message : fallback)
