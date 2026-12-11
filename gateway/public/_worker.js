// Keep the original URL, method, headers and cookies for the forum's CSRF checks.
// A service binding reaches the existing Worker without a public backend URL.
export default {
  fetch(request, env) {
    return env.FORUM.fetch(request);
  }
};
