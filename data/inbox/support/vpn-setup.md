# VPN Setup SUP-200

Ticket type SUP-200. Northline VPN uses Cisco AnyConnect. The server name is vpn.northline.example. Install AnyConnect from the software catalog, then sign in with your Northline email and approve the prompt in the authenticator app. This article is a basic support document. Every employee, HR, and admin may read it. It does not contain salaries, home addresses, HR cases, board decisions, or the finance vault code.

## When to open this ticket

Northline VPN uses Cisco AnyConnect. The server name is vpn.northline.example. Install AnyConnect from the software catalog, then sign in with your Northline email and approve the prompt in the authenticator app.

The VPN article does not include a shared password. There isn't one. It also does not include pay data.

## Steps

- Install Cisco AnyConnect from the software catalog. You do not need a SUP-610 ticket for this title.
- Open AnyConnect and set the server to vpn.northline.example. Do not accept a server name from an email.
- Sign in with your Northline email and the same password you use for email. Approve the authenticator prompt on your phone.
- When the client says Connected, browse to an internal page such as the handbook folder to confirm. Guest Wi-Fi Northline-Guest still needs this tunnel.
- If the client says login failed and you are sure of the password, you are probably inside the 15 minute SUP-100 lock. Wait, then try once.
- Disconnect when you are back on the Austin or Denver corporate network. Leaving the tunnel up is allowed but slower. London corporate days are rare. Use the tunnel there too.
- A new phone means a new authenticator enrollment. Open SUP-200 and write 'authenticator moved.' The desk expires the old enrollment the same day.
- Do not install a second VPN from a customer. If a customer requires their own client, open SUP-610 before you install it. Two VPN clients on one laptop is a known source of dropped robot uploads.

## If it still fails

| What you see | Likely cause | What to do next |
| --- | --- | --- |
| Login failed, password is correct | 15 minute lock from SUP-100 | Wait, then retry once |
| Authenticator prompt never arrives | Wrong device enrolled | SUP-200 with the words authenticator moved |
| Connected, but internal pages do not load | Split tunnel or a captive portal | Disconnect guest Wi-Fi, reconnect, try again |
| Client not in the catalog | Catalog not refreshed | Wait until the next morning, catalogs refresh overnight |
| Customer asks you to install their VPN | Not approved yet | SUP-610 before you install |
| Upload of robot logs fails on the way home | Tunnel dropped | Reconnect AnyConnect and upload the same day |

## Hours and escalation

The service desk watches these tickets on weekdays from 8:00 to 6:00 America/Chicago. A ticket opened after 6:00 is first in the queue the next morning unless the subject line starts with DOWN-ROBOT, which pages customer success instead. Do not mark a password reset or a printer jam as DOWN-ROBOT.

Status of Northline systems, including email, is published at https://status.northline.example. Check that page before you open a duplicate ticket during an outage. A provider outage is not made faster by a second ticket.

## Document control

| Field | Value |
| --- | --- |
| Document ID | SUP-200 |
| Owner | Service desk |
| Classification | Company-wide, support |
| Updated | 2026-10-01 |
| Next review | 2027-10-01 |
