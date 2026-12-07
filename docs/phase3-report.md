# CPSY 300 — Phase 3 Report

## Team and project information

| Item | Details |
|---|---|
| Team name | **[TEAM NAME]** |
| Members | **[MEMBER 1]**, **[MEMBER 2]**, **[MEMBER 3]**, **[MEMBER 4, if applicable]** |
| Repository | **[GITHUB REPOSITORY URL]** |
| Application URL | **[APPLICATION URL]** |
| Function App URL | **[FUNCTION APP DEFAULT DOMAIN]** |
| Resource group | `rg-cpsy300-project-[team]` |
| Function App | `fnrecipes-[team]-[4 digits]` |
| Container App | `carecipes-[team]` |
| AI Language resource | `lang-recipes-[team]-[4 digits]` |
| GitHub OAuth app | `cpsy300-[team]-signin` |

> Replace every square-bracket placeholder before exporting this report to PDF. Do not include the GitHub client secret anywhere in this report.

## 1. Architecture

Insert the completed architecture diagram here. It should show the full system from Phases 1–3, including:

- Visitor/browser and the public recipe dashboard.
- GitHub sign-in through the container app's built-in Authentication.
- Container App and its managed identity.
- Function App and its system-assigned managed identity.
- Service Bus queue and the `storeReview` queue function.
- Cosmos DB reviews/recipes data.
- Azure AI Language.
- Application Insights/log workspace.
- Storage, Event Grid, and any other Phase 1/2 resources.

Label every arrow that uses an identity with the identity and its role. For example:

```text
Function App managed identity -- Cognitive Services User --> Azure AI Language
Container App managed identity -- [ROLE USED IN YOUR PROJECT] --> [RESOURCE]
```

## 2. Identities, roles, and secret

| Identity | Role | Resource | Why this role is sufficient / why it is not larger |
|---|---|---|---|
| Function App system-assigned managed identity | Cognitive Services User | Azure AI Language resource | Allows the queue function to call sentiment and key-phrase analysis without using an API key. |
| [IDENTITY] | [ROLE] | [RESOURCE] | [Explain the least-privilege reason.] |
| [IDENTITY] | [ROLE] | [RESOURCE] | [Explain the least-privilege reason.] |

The GitHub client secret is stored in **[the container app's Authentication secret / Key Vault reference, if the bonus was completed]**. It is not stored in the repository, source code, screenshots, report, or commit messages.

If the registry admin password is enabled, explain why it exists and whether the project instead uses the registry's managed identity. Also explain that platform-generated settings such as `AzureWebJobsStorage` are Azure plumbing, not project secrets that the team uses in code.

## 3. Technical explanation

### Why AI runs in the queue function

The AI analysis runs in the queue function because review submission and review analysis are separate jobs. The web application can accept a review quickly and place it on the Service Bus queue, while `storeReview` processes the message in the background. This keeps the web page responsive and prevents a temporary AI error or delay from causing the visitor's review to be lost. The function stores the review even when Azure AI Language cannot provide a result, so the application remains reliable.

### Sign-in headers

After GitHub sign-in, Azure Container Apps Authentication adds trusted `X-MS-CLIENTPRINCIPAL-*` headers to requests. The application reads the visitor's GitHub identity from these headers and stores the reviewer's name with the review. These headers can be trusted only while the platform Authentication feature is enabled because Azure is responsible for creating and protecting them. The server action checks authentication again before accepting a review; hiding the form alone would not be sufficient security.

### Why the Language keys are never used

The Azure AI Language resource has keys and an endpoint, but the application does not use the keys. Instead, the Function App uses its system-assigned managed identity and the `Cognitive Services User` role. This avoids placing a long-lived credential in source code or application settings and limits the Function App to the permission it needs.

## 4. Privacy and applicable law

If our team operated this site as a small business in Alberta, Alberta's Personal Information Protection Act (PIPA) would generally apply to the collection, use, and disclosure of personal information within Alberta. PIPEDA would apply when personal information crosses provincial or national borders, including relevant transfers to an out-of-province or international service provider. The site uses GitHub for sign-in and Microsoft Azure services for hosting, storage, AI processing, and logs, so the privacy notice must explain those disclosures and locations accurately.

### PIPEDA principles

| Principle | How this application meets it, or what would be needed before real use |
|---|---|
| Accountability | **[Name the team/business privacy contact and describe responsibility for the data.]** |
| Identifying purposes | Reviews are collected to display recipe feedback, identify the reviewer, and analyze sentiment and key phrases. |
| Consent | The review form requires GitHub sign-in and the privacy page explains the collection and use of review information. **[Add how consent is recorded, if applicable.]** |
| Limiting collection | The app collects only the GitHub name, rating, comment, recipe, time, derived sentiment/key phrases, sign-in cookie, and necessary log entry. |
| Limiting use, disclosure and retention | Reviews are used for the dashboard and AI analysis, disclosed to dashboard visitors as described, and retained until teardown. Logs remain for the Application Insights workspace retention period. |
| Accuracy | Reviewers can see the submitted information. **[Describe how corrections would be handled before real-world use.]** |
| Safeguards | Authentication protects review submission, secrets are kept in platform secret storage, and Azure AI access uses managed identity and least privilege. |
| Openness | The privacy page identifies what is collected, why it is collected, where it is processed/stored, and how long it is retained. |
| Individual access | **[Explain the named contact and process for requesting access or deletion.]** |
| Challenging compliance | **[Name the contact and describe how a privacy concern or complaint would be handled.]** |

### Privacy-page details to verify

The live privacy page must state:

- The team/business name and members.
- The exact information collected and the purpose for each item.
- Who can see the review information.
- Azure and GitHub processing/storage locations, including whether anything leaves Canada.
- Retention for reviews and Application Insights logs.
- How to request access or deletion, including a named contact and SAIT email address.
- What the team would do if review data were leaked and who would be notified.

## 5. Cost estimate and actual cost

### Estimated monthly cost

Attach the Excel export from the Azure Pricing Calculator as a separate submission file. The estimate is based on 1,000 visitors, 200 reviews, and one CSV upload per week, plus the following assumptions:

| Service | Assumption | Estimated monthly cost |
|---|---|---:|
| Azure Container Apps | [Assumption] | $[ ] |
| Azure Container Registry (Standard) | [Assumption] | $[ ] |
| Azure Functions (Flex Consumption) | [Assumption] | $[ ] |
| Azure Cosmos DB | 1,000 RU/s; free tier applied if eligible | $[ ] |
| Azure Blob Storage | Uploads account and Function App storage account | $[ ] |
| Event Grid | Uploads system topic | $[ ] |
| Service Bus | Basic tier | $[ ] |
| Azure AI Language | 200 reviews × two text records per review | $[ ] |
| Azure Monitor / Application Insights | [Log-volume assumption] | $[ ] |
| Key Vault, if bonus completed | [Assumption] | $[ ] |
| **Total** |  | **$[ ]** |

### Actual cost

- Billing period: **[MONTH / DATE RANGE]**
- Azure Cost Management total, or Education credit evidence: **$[AMOUNT / CREDIT REMAINING]**
- Difference from estimate: **[Explain the difference, such as free grants, free tiers, low traffic, or billing delay.]**

## 6. Evidence screenshots

Insert the following screenshots, with captions and brief explanations. Remove any secret values before inserting them.

| Screenshot | Required evidence | Insert here |
|---:|---|---|
| 1 | `storeReview` invocation showing stored review, sentiment, phrases, and delivery count | **[INSERT SCREENSHOT 1]** |
| 2 | `/api/reviews` JSON showing sentiment, scores, and key phrases | **[INSERT SCREENSHOT 2]** |
| 3 | Review page showing `Signed in as <name>` | **[INSERT SCREENSHOT 3]** |
| 4 | Dashboard review showing the reviewer's name, sentiment, and key phrases | **[INSERT SCREENSHOT 4]** |
| 5 | Container App Secrets page and Function App environment variables with values hidden | **[INSERT SCREENSHOT 5]** |
| 6 | Language resource role assignment showing the Function App as `Cognitive Services User` | **[INSERT SCREENSHOT 6]** |
| 7 | Completed live privacy page with no square-bracket placeholders | **[INSERT SCREENSHOT 7]** |
| 8 | Project Cost Analysis, or Education credit page if cost analysis has no data | **[INSERT SCREENSHOT 8]** |
| 9 | Post-teardown Azure group list and empty deleted-Language-resource list | **[INSERT SCREENSHOT 9]** |
| 10 | GitHub OAuth Apps list after deleting the project OAuth app | **[INSERT SCREENSHOT 10]** |

## 7. Contribution report

Every change to `main` must have arrived through a pull request approved by a teammate. Each member must author and review at least one pull request where possible.

| Member | Work completed | Pull requests authored | Pull requests reviewed | Agreed contribution |
|---|---|---|---|---:|
| [MEMBER 1] | [Work] | [PR numbers/links] | [PR numbers/links] | [ ]% |
| [MEMBER 2] | [Work] | [PR numbers/links] | [PR numbers/links] | [ ]% |
| [MEMBER 3] | [Work] | [PR numbers/links] | [PR numbers/links] | [ ]% |
| [MEMBER 4] | [Work] | [PR numbers/links] | [PR numbers/links] | [ ]% |

The percentages total **100%**.

Member confirmations:

| Member | Typed name / confirmation |
|---|---|
| [MEMBER 1] | **[TYPE NAME]** |
| [MEMBER 2] | **[TYPE NAME]** |
| [MEMBER 3] | **[TYPE NAME]** |
| [MEMBER 4] | **[TYPE NAME]** |

## Final submission checklist

- [ ] All square-bracket placeholders are removed.
- [ ] All resource names and URLs are correct.
- [ ] Architecture diagram covers all three phases and labels identity-based arrows.
- [ ] Identity/role/secret table is complete.
- [ ] Privacy page is live and matches the report.
- [ ] PIPEDA table has all ten principles.
- [ ] Cost estimate and actual cost are included.
- [ ] Screenshots 1–10 are inserted and secrets are hidden.
- [ ] Teardown was completed only after the live presentation.
- [ ] Contribution report is complete and totals 100%.
- [ ] PDF report is exported.
- [ ] Excel pricing-calculator export is attached.
- [ ] Repository URL, Application URL, and Function App URL are submitted in D2L.

