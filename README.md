# Elearn

Elearn is a self-hosted learning platform for managing multiple academies on one installation. Each academy can publish its own storefront and offer courses, books, quizzes, assessments, and certificates.

![Elearn platform overview](docs/assets/banner.svg)

## Applications

| Application | Who uses it | API |
| --- | --- | --- |
| System Console | Platform operators who manage academies, plans, billing, and integrations | `apps/console-api` |
| Academy Admin | School staff who manage courses, learners, and the storefront | `apps/admin-api` |
| Learner Storefront | Learners who browse, purchase, and take courses | `apps/learner-api` |

The three Next.js applications live in `apps/console`, `apps/admin`, and `apps/web`. The APIs share PostgreSQL, and Redis backs queues and sessions.

## Configuration

- [Architecture](docs/architecture/HLD.md)
- [Environment variables](docs/guides/configuration.md)
- [Email, payments, storage, and other provider settings](docs/guides/connect-real-providers.md)

Database migrations live in `db/migrations`. Keep credentials in local environment files or the hosting provider's secret settings.

## Attribution and license

Elearn is based on the [original open-source LMS](https://github.com/euron-sde-team/euron-open-multi-tenant-lms). The upstream MIT notice follows.

<details>
<summary>MIT license</summary>

```text
MIT License

Copyright (c) 2026 ENGAGESPHERE TECHNOLOGY PRIVATE LIMITED and the Euron Open Multi-Tenant LMS contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

</details>
