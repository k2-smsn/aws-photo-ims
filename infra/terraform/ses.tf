# EMAIL
# SES emails the sender address a verification link. While the account is in the SES sandbox, every recipient must
# be verified too; `docs/deployment.md` shows how.

resource "aws_ses_email_identity" "sender" {
  email = var.ses_sender_email
}
