// PHONE NUMBER FIELD
// Input attributes for every phone number field. They match the API's own check (digits with spaces, dashes,
// dots, brackets and an optional leading plus), so the browser stops a value the API would refuse and the form
// shows the problem under the field. The API still checks the value itself.
export const PHONE_FIELD = {
  type: "tel",
  inputMode: "tel",
  autoComplete: "tel",
  maxLength: 30,
  pattern: "\\+?[0-9 .\\(\\)\\-]{7,30}",
  title: "Digits, with spaces, dashes or a leading +, such as 0917 123 4567",
} as const;
