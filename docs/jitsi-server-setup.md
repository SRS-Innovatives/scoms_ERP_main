# Own Jitsi server for SCOMS Online Meetings

With your own Jitsi server, parent-teacher meetings run **inside** the SCOMS portals and the parent app.
Only people holding a one-time pass from SCOMS can enter, and the teacher is the host. Until you set this
up, SCOMS uses the free meet.jit.si, so nothing breaks in the meantime.

Total time: about 45 minutes. Cost: a DigitalOcean Droplet (about $24/month for 4 GB; check the current
price) plus a domain name (about ₹800–1,000/year).

---

## 1. Buy a domain

Buy one from GoDaddy, Hostinger or BigRock (for example `yourschool.in`). The video server will live at a
sub-name such as **`meet.yourschool.in`**.

## 2. Create the Droplet (DigitalOcean)

1. Create → Droplets.
2. **Region:** Bangalore (BLR1).
3. **Image:** Ubuntu 24.04 (LTS) x64.
4. **Size:** Basic → Regular → **4 GB RAM / 2 vCPU**. That's enough for a few class meetings at once
   (roughly 50–80 people). You can resize later.
5. **Authentication:** SSH key (recommended) or a strong password.
6. Create it and note its **IP address** (for example `139.59.x.x`).

> Billing starts as soon as the Droplet exists, even when it is switched off. Destroy it if you stop using it.

## 3. Point the name at the server (DNS)

In your domain's DNS settings, add an **A record** with:

- **Name:** `meet`
- **Value:** the Droplet's IP
- **TTL:** 600

Wait until `ping meet.yourschool.in` shows the Droplet's IP. This usually takes 5–30 minutes.

## 4. Open the ports

In DigitalOcean → Networking → Firewalls, create a firewall for the Droplet with these **inbound** rules:

| Type | Protocol | Port |
|---|---|---|
| SSH | TCP | 22 |
| HTTP | TCP | 80 |
| HTTPS | TCP | 443 |
| Custom | **UDP** | **10000** (the video itself) |

## 5. Install Jitsi (on the Droplet)

Connect with `ssh root@<droplet-ip>`, then run:

```bash
# Docker
apt-get update && apt-get install -y ca-certificates curl unzip
curl -fsSL https://get.docker.com | sh

# the official Jitsi Docker setup, latest release
mkdir -p /opt && cd /opt
wget -O jitsi.zip "$(curl -s https://api.github.com/repos/jitsi/docker-jitsi-meet/releases/latest | grep zipball_url | cut -d '"' -f 4)"
unzip -q jitsi.zip && mv jitsi-docker-jitsi-meet-* jitsi && cd jitsi
cp env.example .env
./gen-passwords.sh
mkdir -p ~/.jitsi-meet-cfg/{web,transcripts,prosody/config,prosody/prosody-plugins-custom,jicofo,jvb,jigasi,jibri}

# the secret SCOMS signs the one-time passes with — keep it private
openssl rand -hex 32
```

Copy the long value the last command prints. That is your **App secret**.

## 6. Settings (`/opt/jitsi/.env`)

Open the file with `nano /opt/jitsi/.env`. Set or change these lines, replacing the example values with your own:

```ini
PUBLIC_URL=https://meet.yourschool.in
TZ=Asia/Kolkata

# HTTPS certificate (free, renews by itself)
ENABLE_LETSENCRYPT=1
LETSENCRYPT_DOMAIN=meet.yourschool.in
LETSENCRYPT_EMAIL=you@yourschool.in
HTTP_PORT=80
HTTPS_PORT=443

# the video goes straight to the Droplet's address
JVB_ADVERTISE_IPS=<droplet-ip>

# only people with a SCOMS pass can enter
ENABLE_AUTH=1
AUTH_TYPE=jwt
ENABLE_GUESTS=0
JWT_APP_ID=scoms
JWT_APP_SECRET=<the long value from step 5>
JWT_ACCEPTED_ISSUERS=scoms
JWT_ACCEPTED_AUDIENCES=jitsi

# hosts come from the pass (the teacher), not "whoever arrived first"
ENABLE_AUTO_OWNER=false

# straight into the call, no extra screen
ENABLE_PREJOIN_PAGE=0
```

Then start Jitsi:

```bash
cd /opt/jitsi && docker compose up -d
docker compose ps          # all of web, prosody, jicofo, jvb should be "running"
```

Open `https://meet.yourschool.in` in a browser. You should see the Jitsi page with a padlock (HTTPS).
Starting a meeting there directly must **not** work, because no pass is given.

## 7. Connect SCOMS

1. Go to SCOMS Super Admin → **Integrations** → **Video meeting server**.
2. Choose **Own Jitsi server** and enter:
   - **Server address:** `https://meet.yourschool.in`
   - **App ID:** `scoms`
   - **App secret:** the long value from step 5
3. Press **Save**, then **Test connection**. You should see "meet.yourschool.in is a working Jitsi server".
4. Hold a test meeting: a teacher presses **Start** (portal), and a parent presses **Join** (portal or app).
   Check these three things:
   - the call opens inside SCOMS;
   - the teacher has host controls (mute everyone, remove someone, end for all);
   - the parent shows as "Parent of …".

If the teacher does not get host controls, your Jitsi version needs its token-based host setting switched
on. Tell the SCOMS developer and it is a one-line change on the server.

To go back to the free meet.jit.si at any time, choose **Free Jitsi** and save. Existing meetings keep working.

## 8. Later

- **Updates (monthly):** `cd /opt/jitsi && docker compose pull && docker compose up -d`
- **Bigger meetings:** resize the Droplet to 8 GB / 4 vCPU in DigitalOcean (Resize). It takes a few minutes of downtime.
- **Security policy (CSP):** when the SCOMS portals' security policy is switched from "report" to
  "enforce", add `https://meet.yourschool.in` to `frame-src` and `script-src`.
- **Recording:** needs a separate, bigger recording server (Jibri). This is not part of this setup.
