# Password Reset SUP-100

Ticket type SUP-100. If you are locked out of your Northline account, open https://help.northline.example/reset. Five failed passwords lock the account for 15 minutes. After that, the reset page emails a one-time link. The service desk does not tell you your current password. This article is a basic support document. Every employee, HR, and admin may read it. It does not contain salaries, home addresses, HR cases, board decisions, or the finance vault code.

## When to open this ticket

If you are locked out of your Northline account, open https://help.northline.example/reset. Five failed passwords lock the account for 15 minutes. After that, the reset page emails a one-time link. The service desk does not tell you your current password.

This article does not show your password, anyone else's password, or a salary. HR cannot look up a password either. There is nothing to retrieve.

## Steps

- Go to https://help.northline.example/reset from a phone or another computer if the locked machine is the only one you have.
- Enter your Northline email. The page always says a message was sent, even when the email is not on file, so that the page cannot be used to discover accounts.
- Wait for the one-time link. It expires in 20 minutes. If it does not arrive, check junk, then wait out the 15 minute lock before you try again.
- Choose a new password of at least 14 characters. Do not reuse the last five passwords. The page rejects a password that contains your email name.
- Sign in to email first, then Slack, then Cisco AnyConnect using vpn.northline.example. The VPN uses the same password.
- If you typed the password into a page that was not help.northline.example, stop and email security@northline.example before you reset. That is a phishing follow-up, not a normal SUP-100.
- A shared mailbox does not reset on this page. Finance and People shared mailboxes are reset by the mailbox owner opening a SUP-100 and naming the mailbox.
- Contractors use the same page until their end date. After that date the reset page will not issue a link, and the service desk will not override it.

## If it still fails

| What you see | Likely cause | What to do next |
| --- | --- | --- |
| Lock message and you just mistyped | Five failures, 15 minute lock | Wait 15 minutes. Do not keep trying. |
| No email after 10 minutes | Junk folder, or the lock has not cleared | Check junk, wait, then open SUP-100 |
| Link opens and says expired | More than 20 minutes passed | Start again at the reset page |
| New password rejected | Shorter than 14, or one of the last five | Pick a longer passphrase |
| VPN still fails after email works | AnyConnect cached the old password | Quit AnyConnect fully, then sign in. See SUP-200. |
| You clicked a payroll link first | Possible phishing | security@northline.example the same hour |

## Hours and escalation

The service desk watches these tickets on weekdays from 8:00 to 6:00 America/Chicago. A ticket opened after 6:00 is first in the queue the next morning unless the subject line starts with DOWN-ROBOT, which pages customer success instead. Do not mark a password reset or a printer jam as DOWN-ROBOT.

Status of Northline systems, including email, is published at https://status.northline.example. Check that page before you open a duplicate ticket during an outage. A provider outage is not made faster by a second ticket.

## Document control

| Field | Value |
| --- | --- |
| Document ID | SUP-100 |
| Owner | Service desk |
| Classification | Company-wide, support |
| Updated | 2026-10-01 |
| Next review | 2027-10-01 |
