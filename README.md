<h1 align="center">
  <a href="https://github.com/catalathegreat/nomos">
    <img src="docs/nomosIcon.svg" alt="Logo" width="100" height="100">
  </a>
</h1>

<div align="center">
  <h1>Nomos Map</h1>
  <a href="#about"><strong>Explore the screenshots »</strong></a>
  <br />
  <br />
  <a href="https://github.com/catalathegreat/nomos/issues/new?assignees=&labels=bug&template=01_BUG_REPORT.md&title=bug%3A+">Report a Bug</a>
  ·
  <a href="https://github.com/catalathegreat/nomos/issues/new?assignees=&labels=enhancement&template=02_FEATURE_REQUEST.md&title=feat%3A+">Request a Feature</a>
  .
  <a href="https://github.com/catalathegreat/nomos/issues/new?assignees=&labels=question&template=04_SUPPORT_QUESTION.md&title=support%3A+">Ask a Question</a>
</div>

> [!NOTE]
> This project has been mostly vibe-coded

> [!WARNING]
> Original setup and simulation code is prepared by Arda Zorbozan

<div align="center">
<br />

[![Project License](https://badgen.net//github/license/catalathegreat/nomos)](LICENSE)

![](https://badgen.net/github/merged-prs/catalathegreat/nomos)
![](https://badgen.net/github/contributors/catalathegreat/nomos)
</div>

<details open="open">
<summary>Table of Contents</summary>

- [About](#about)
  - [Built With](#built-with)
- [Getting Started](#getting-started)
  - [Prerequisites](#prerequisites)
  - [Installation](#installation)
  - [Environment variables](#environment-variables)
- [Usage](#usage)
- [Roadmap](#roadmap)
- [Docs](#docs)
- [Support](#support)
- [Project assistance](#project-assistance)
- [Contributing](#contributing)
- [Authors & contributors](#authors--contributors)
- [License](#license)

</details>

---

## About

It is a shared map for simulations (eg. Model UN), as easy to use as Google My Maps and with a server-side filtering. The Administrator chooses who sees what they put on the map, and each participant only sees what the Administrator allows them.

<details>
<summary>Screenshots</summary>
<br>

|                               |                               |
| :---------------------------: | :---------------------------: |
| <img src="docs/images/00001Screenshot.png" width="100%"> | <img src="docs/images/00002Screenshot.png" width="100%"> |
| <img src="docs/images/00003Screenshot.png" width="100%"> | <img src="docs/images/00004Screenshot.png" width="100%"> |

</details>

### Built With

- [Node.js](https://nodejs.org/)
- [Express](https://expressjs.com/)
- [Socket.io](https://socket.io/)
- [Leaflet](https://leafletjs.com/)
- [Leaflet Geoman Free](https://geoman.io/leaflet-geoman-free)
- [Turf.js](https://turfjs.org/)

## Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) 22.15 or later
- [npm](https://www.npmjs.com/) (included with Node.js)

### Installation

```bash
git clone https://github.com/catalathegreat/nomos.git
cd nomos
npm install
```

Node.js 22.15 or later is required.

### Environment variables

Nomos is configured with environment variables. Copy `.env.example` to `.env`
and fill in the values, starting with `NOMOS_SETUP_KEY` (required in
production):

```bash
cp .env.example .env
# edit .env and set NOMOS_SETUP_KEY
```

The full bilingual reference is in [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md)
(variable-by-variable: purpose, example value, required/optional, default).

Nomos ortam degiskenleri ile yapilandirilir. `.env.example`'i `.env`'ye
kopyalayin ve degerleri doldurun, baslangic icin `NOMOS_SETUP_KEY`'i
(yayinda gerekli) ayarlayin:

```bash
cp .env.example .env
# .env'i duzenleyin ve NOMOS_SETUP_KEY'i girin
```

Tam iki dilli referans [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md)'dedir
(degisken basina: amac, ornek deger, gerekli/istege bagli, varsayilan).

## Usage

### With startup script

First, run the respective file for your operating system.

- `Nomos Başlat.bat` (Windows)
- `Nomos Başlat.command` (macOS)
- `sh "Nomos Başlat.sh"` (Unix)

A terminal window opens, the site opens in your browser and prints a
`https://{}.trycloudflare.com` address for delegates.

**To start it by hand:**

```bash
npm install
npm start
```

The server prints `http://localhost:3000` and a local network address for delegates on the same Wi-Fi.

## Roadmap

See the [open issues](https://github.com/catalathegreat/nomos/issues) for a list of proposed features (and known issues).

## Docs

Additional documentation lives in [docs/](docs/):

| File | What it covers |
|------|----------------|
| [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md) | All environment variables (purpose, example value, required/optional, default), bilingual Turkish/English |
| [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md) | How to contribute: dev setup, issues, pull requests, conventional commits |
| [docs/DEPLOYMENT-OPTIONS.md](docs/DEPLOYMENT-OPTIONS.md) | Deployment options compared: Cloudflare Tunnel, Docker Compose + Caddy, systemd, Fly.io, PaaS, serverless |
| [docs/CODE_OF_CONDUCT.md](docs/CODE_OF_CONDUCT.md) | Community code of conduct (Contributor Covenant v1.4) |

- [Top Feature Requests](https://github.com/catalathegreat/nomos/issues?q=label%3Aenhancement+is%3Aopen+sort%3Areactions-%2B1-desc) (Add your votes using the 👍 reaction)
- [Top Bugs](https://github.com/catalathegreat/nomos/issues?q=is%3Aissue+is%3Aopen+label%3Abug+sort%3Areactions-%2B1-desc) (Add your votes using the 👍 reaction)
- [Newest Bugs](https://github.com/catalathegreat/nomos/issues?q=is%3Aopen+is%3Aissue+label%3Abug)

## Support
Reach out to the maintainer at one of the following places:

- [GitHub issues](https://github.com/catalathegreat/nomos/issues/new?assignees=&labels=question&template=04_SUPPORT_QUESTION.md&title=support%3A+)
- Contact options listed on [this GitHub profile](https://github.com/catalathegreat)

## Project assistance

If you want to say **thank you** or/and support active development of Nomos Map:

- Add a [GitHub Star](https://github.com/catalathegreat/nomos) to the project.
- Tweet about the Nomos Map.
- Write interesting articles about the project on [Dev.to](https://dev.to/), [Medium](https://medium.com/) or your personal blog.

Together, we can make Nomos Map **better**!

## Contributing

First off, thanks for taking the time to contribute! Contributions are what make the open-source community such an amazing place to learn, inspire, and create. Any contributions you make will benefit everybody else and are **greatly appreciated**.


Please read [our contribution guidelines](docs/CONTRIBUTING.md), and thank you for being involved!

## Authors & contributors

The original setup of this project, including the simulation code, is by Arda Zorbozan.

Currently maintained by: [@catalathegreat](https://github.com/catalathegreat)

For a full list of all authors and contributors, see [the contributors page](https://github.com/catalathegreat/nomos/contributors).


## License

This project is licensed under the **MIT license**.

See [LICENSE](LICENSE) for more information.
