// Sends app routes to `index.html` so React Router can draw them. Requests for real files, which have an
// extension, and for the API pass through unchanged.
function handler(event) {
  var request = event.request;
  var uri = request.uri;
  if (uri.startsWith("/api/") || uri.split("/").pop().includes(".")) return request;
  request.uri = "/index.html";
  return request;
}
