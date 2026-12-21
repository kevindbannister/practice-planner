import { test } from "node:test";
import assert from "node:assert/strict";
import { clientEmails, sendEmail } from "../src/lib/emailTasks";

test("emails go to the main address unless the second is chosen", () => {
  assert.equal(sendEmail({ Email: "a@x.com", Email2: "b@y.com" }), "a@x.com");
  assert.equal(sendEmail({ Email: "a@x.com", Email2: "b@y.com", EmailUse: "other" }), "b@y.com");
  assert.equal(sendEmail({ Email: "a@x.com", Email2: "", EmailUse: "other" }), "a@x.com");
  assert.equal(sendEmail(undefined), "");
});

test("mail from either address matches the client", () => {
  assert.deepEqual(clientEmails({ Email: "A@x.com", Email2: "b@y.com; a@x.com" }), ["a@x.com", "b@y.com"]);
});
