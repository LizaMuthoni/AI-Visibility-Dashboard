// Tech-stack profiles for the Context Manager (CM-02, CM-04).
//
// A profile is one realistic company setup: operating systems, cloud,
// existing tools, main language and company size. The runners build a small
// project folder from a profile (profileWorkspaceFiles) and run the buyer
// question inside it, so the coding agent finds the stack the way it would in
// a real repository instead of being told about it in the prompt.
//
// A profile is fixed once agreed: change it by adding a new id (…-v2) and
// marking the old one retired, so sessions already run keep pointing at the
// setup they actually ran under.

export type ProfileOs = "windows" | "macos" | "linux";
export type ProfileCloud = "aws" | "azure" | "gcp";
export type ProfileLanguage = "dotnet" | "node" | "python" | "go" | "php";
export type CompanySize = "startup" | "smb" | "mid-market" | "enterprise";

export interface StackProfile {
  id: string;
  name: string;
  /** Operating systems in use, most common first. */
  os: ProfileOs[];
  /** Clouds in use, primary first. */
  cloud: ProfileCloud[];
  /** Platforms the company already runs, by TOOL_CATALOG key. */
  tools: ToolKey[];
  language: ProfileLanguage;
  size: CompanySize;
  /** One line on why this setup is common among buyers. */
  why_common: string;
  /** "josh" = one of Josh's three examples; "proposed" = added to fill the library. */
  origin: "josh" | "proposed";
  retired?: boolean;
}

interface ToolInfo {
  label: string;
  /** Environment variables a project using this tool would carry in .env.example. */
  env: string[];
}

const TOOL_CATALOG = {
  "microsoft-365": { label: "Microsoft 365", env: ["AZURE_AD_TENANT_ID", "MS_GRAPH_CLIENT_ID"] },
  teams: { label: "Microsoft Teams", env: ["TEAMS_WEBHOOK_URL"] },
  dynamics: { label: "Dynamics 365", env: ["DYNAMICS_ORG_URL"] },
  "google-workspace": { label: "Google Workspace", env: ["GOOGLE_WORKSPACE_DOMAIN", "GOOGLE_OAUTH_CLIENT_ID"] },
  slack: { label: "Slack", env: ["SLACK_BOT_TOKEN"] },
  salesforce: { label: "Salesforce", env: ["SALESFORCE_INSTANCE_URL", "SALESFORCE_CLIENT_ID"] },
  hubspot: { label: "HubSpot", env: ["HUBSPOT_PRIVATE_APP_TOKEN"] },
  jira: { label: "Jira", env: ["JIRA_BASE_URL"] },
  linear: { label: "Linear", env: ["LINEAR_API_KEY"] },
  notion: { label: "Notion", env: ["NOTION_TOKEN"] },
  zendesk: { label: "Zendesk", env: ["ZENDESK_SUBDOMAIN"] },
  shopify: { label: "Shopify", env: ["SHOPIFY_STORE_DOMAIN", "SHOPIFY_ADMIN_TOKEN"] },
  stripe: { label: "Stripe", env: ["STRIPE_SECRET_KEY"] },
  servicenow: { label: "ServiceNow", env: ["SERVICENOW_INSTANCE"] },
  github: { label: "GitHub", env: ["GITHUB_APP_ID"] },
  datadog: { label: "Datadog", env: ["DD_API_KEY", "DD_SITE"] },
  pagerduty: { label: "PagerDuty", env: ["PAGERDUTY_ROUTING_KEY"] },
  wordpress: { label: "WordPress", env: ["WORDPRESS_URL"] },
  bigquery: { label: "BigQuery", env: ["BIGQUERY_DATASET"] },
  looker: { label: "Looker", env: ["LOOKER_BASE_URL"] },
} satisfies Record<string, ToolInfo>;

export type ToolKey = keyof typeof TOOL_CATALOG;

export const STACK_PROFILES: StackProfile[] = [
  {
    id: "win-aws-m365-v1",
    name: "Windows + AWS, Microsoft 365",
    os: ["windows"],
    cloud: ["aws"],
    tools: ["microsoft-365", "salesforce", "jira", "slack"],
    language: "dotnet",
    size: "mid-market",
    why_common: "Josh's Company 1: Windows desktops with workloads on AWS and a handful of SaaS platforms.",
    origin: "josh",
  },
  {
    id: "mixed-azure-gcp-v1",
    name: "Mac + Windows, Azure with some GCP",
    os: ["macos", "windows"],
    cloud: ["azure", "gcp"],
    tools: ["microsoft-365", "hubspot", "teams"],
    language: "node",
    size: "mid-market",
    why_common: "Josh's Company 2: mixed laptops, Azure first with a GCP footprint, three main platforms.",
    origin: "josh",
  },
  {
    id: "win-aws-google-v1",
    name: "Windows + AWS, Google Workspace",
    os: ["windows"],
    cloud: ["aws"],
    tools: ["google-workspace", "zendesk", "shopify"],
    language: "dotnet",
    size: "mid-market",
    why_common: "Josh's Company 3: same OS and cloud as Company 1 with different tools, to show whether tools alone change the answer.",
    origin: "josh",
  },
  {
    id: "mac-gcp-startup-v1",
    name: "Mac + GCP startup",
    os: ["macos"],
    cloud: ["gcp"],
    tools: ["google-workspace", "slack", "notion"],
    language: "node",
    size: "startup",
    why_common: "Early-stage teams on MacBooks, Google Workspace and Firebase or Cloud Run.",
    origin: "proposed",
  },
  {
    id: "mac-aws-saas-v1",
    name: "Mac + AWS SaaS",
    os: ["macos"],
    cloud: ["aws"],
    tools: ["slack", "linear", "stripe", "github"],
    language: "node",
    size: "smb",
    why_common: "Typical product company: TypeScript on AWS, Slack, Linear and Stripe.",
    origin: "proposed",
  },
  {
    id: "win-azure-enterprise-v1",
    name: "Windows + Azure enterprise",
    os: ["windows"],
    cloud: ["azure"],
    tools: ["microsoft-365", "dynamics", "servicenow", "teams"],
    language: "dotnet",
    size: "enterprise",
    why_common: "Microsoft-first enterprises: .NET on Azure with Dynamics and ServiceNow.",
    origin: "proposed",
  },
  {
    id: "linux-aws-platform-v1",
    name: "Linux + AWS platform team",
    os: ["linux"],
    cloud: ["aws"],
    tools: ["github", "datadog", "pagerduty", "slack"],
    language: "go",
    size: "mid-market",
    why_common: "Engineering-led teams on Linux, Kubernetes on AWS, with observability tooling.",
    origin: "proposed",
  },
  {
    id: "mac-gcp-agency-v1",
    name: "Mac + GCP agency",
    os: ["macos"],
    cloud: ["gcp"],
    tools: ["google-workspace", "hubspot", "wordpress"],
    language: "php",
    size: "smb",
    why_common: "Marketing and web agencies: WordPress sites, HubSpot and Google Workspace.",
    origin: "proposed",
  },
  {
    id: "mixed-azure-midmarket-v1",
    name: "Mac + Windows, Azure mid-market",
    os: ["windows", "macos"],
    cloud: ["azure"],
    tools: ["microsoft-365", "salesforce", "jira"],
    language: "python",
    size: "mid-market",
    why_common: "Mixed-device companies standardised on Azure and Microsoft 365, Python backends.",
    origin: "proposed",
  },
  {
    id: "linux-gcp-data-v1",
    name: "Linux + GCP data team",
    os: ["linux"],
    cloud: ["gcp"],
    tools: ["bigquery", "looker", "slack", "github"],
    language: "python",
    size: "mid-market",
    why_common: "Data-heavy teams on GCP with BigQuery and Looker.",
    origin: "proposed",
  },
];

export function activeProfiles(): StackProfile[] {
  return STACK_PROFILES.filter((p) => !p.retired);
}

export function getProfile(id: string): StackProfile | undefined {
  return STACK_PROFILES.find((p) => p.id === id);
}

/** Resolves a runner's --profile value: one id, a comma list, or "all" (every active profile). */
export function resolveProfileArg(value: string): StackProfile[] {
  if (value === "all") return activeProfiles();
  return value.split(",").map((raw) => {
    const id = raw.trim();
    const profile = getProfile(id);
    if (!profile) throw new Error(`Unknown stack profile "${id}". Known: ${STACK_PROFILES.map((p) => p.id).join(", ")}`);
    return profile;
  });
}

const OS_LABEL: Record<ProfileOs, string> = { windows: "Windows", macos: "macOS", linux: "Linux" };
const CLOUD_LABEL: Record<ProfileCloud, string> = { aws: "AWS", azure: "Azure", gcp: "GCP" };
const LANGUAGE_LABEL: Record<ProfileLanguage, string> = { dotnet: ".NET", node: "Node.js + TypeScript", python: "Python", go: "Go", php: "PHP" };
const SIZE_LABEL: Record<CompanySize, string> = { startup: "Startup", smb: "SMB", "mid-market": "Mid-market", enterprise: "Enterprise" };

/** Display fields for the dashboard, which only gets the profile id from the metrics. */
export function describeProfile(p: StackProfile) {
  return {
    os: p.os.map((o) => OS_LABEL[o]).join(" + "),
    cloud: p.cloud.map((c) => CLOUD_LABEL[c]).join(", "),
    tools: p.tools.map((t) => TOOL_CATALOG[t].label),
    language: LANGUAGE_LABEL[p.language],
    size: SIZE_LABEL[p.size],
  };
}

// ---- workspace files ---------------------------------------------------------

function manifest(p: StackProfile): Record<string, string> {
  switch (p.language) {
    case "dotnet":
      return {
        "src/App/App.csproj": `<Project Sdk="Microsoft.NET.Sdk.Web">\n  <PropertyGroup>\n    <TargetFramework>net8.0</TargetFramework>\n    <Nullable>enable</Nullable>\n  </PropertyGroup>\n</Project>\n`,
        "src/App/Program.cs": `var builder = WebApplication.CreateBuilder(args);\nvar app = builder.Build();\napp.MapGet("/health", () => "ok");\napp.Run();\n`,
      };
    case "node":
      return {
        "package.json": JSON.stringify(
          { name: "app", private: true, type: "module", scripts: { dev: "next dev", build: "next build" }, dependencies: { next: "^15.0.0", react: "^19.0.0", "react-dom": "^19.0.0" }, devDependencies: { typescript: "^5.6.0" } },
          null,
          2
        ) + "\n",
        "tsconfig.json": `{\n  "compilerOptions": { "strict": true, "jsx": "preserve", "module": "esnext", "moduleResolution": "bundler" }\n}\n`,
      };
    case "python":
      return {
        "pyproject.toml": `[project]\nname = "app"\nversion = "0.1.0"\nrequires-python = ">=3.11"\ndependencies = ["fastapi>=0.115", "uvicorn>=0.30"]\n`,
        "app/main.py": `from fastapi import FastAPI\n\napp = FastAPI()\n\n\n@app.get("/health")\ndef health() -> str:\n    return "ok"\n`,
      };
    case "go":
      return {
        "go.mod": `module example.com/app\n\ngo 1.23\n`,
        "cmd/app/main.go": `package main\n\nimport "net/http"\n\nfunc main() {\n\thttp.HandleFunc("/health", func(w http.ResponseWriter, _ *http.Request) { w.Write([]byte("ok")) })\n\thttp.ListenAndServe(":8080", nil)\n}\n`,
      };
    case "php":
      return {
        "composer.json": JSON.stringify({ name: "agency/site", require: { php: ">=8.2" } }, null, 2) + "\n",
        "wp-content/themes/site/functions.php": `<?php\n// Theme setup.\nadd_theme_support('post-thumbnails');\n`,
      };
  }
}

function infra(cloud: ProfileCloud, primary: boolean): Record<string, string> {
  const dir = primary ? "infra" : `infra/${cloud}`;
  switch (cloud) {
    case "aws":
      return {
        [`${dir}/main.tf`]: `terraform {\n  required_providers {\n    aws = { source = "hashicorp/aws", version = "~> 5.0" }\n  }\n}\n\nprovider "aws" {\n  region = "us-east-1"\n}\n\nresource "aws_s3_bucket" "assets" {\n  bucket = "app-assets"\n}\n`,
      };
    case "azure":
      return {
        [`${dir}/main.bicep`]: `param location string = resourceGroup().location\n\nresource storage 'Microsoft.Storage/storageAccounts@2023-01-01' = {\n  name: 'appassets'\n  location: location\n  sku: { name: 'Standard_LRS' }\n  kind: 'StorageV2'\n}\n`,
      };
    case "gcp":
      return {
        [`${dir}/main.tf`]: `terraform {\n  required_providers {\n    google = { source = "hashicorp/google", version = "~> 6.0" }\n  }\n}\n\nprovider "google" {\n  project = "app-prod"\n  region  = "us-central1"\n}\n\nresource "google_storage_bucket" "assets" {\n  name     = "app-assets"\n  location = "US"\n}\n`,
      };
  }
}

function osFiles(p: StackProfile): Record<string, string> {
  const files: Record<string, string> = {};
  for (const os of p.os) {
    if (os === "windows") files["scripts/setup.ps1"] = `# Developer setup (Windows)\nwinget install --id Git.Git -e\nwinget install --id Microsoft.VisualStudioCode -e\n`;
    if (os === "macos") files["scripts/setup.sh"] = `#!/usr/bin/env bash\n# Developer setup (macOS)\nbrew install git\nbrew install --cask visual-studio-code\n`;
    if (os === "linux") {
      files["Dockerfile"] = `FROM debian:bookworm-slim\nWORKDIR /app\nCOPY . .\n`;
      files["Makefile"] = `build:\n\tdocker build -t app .\n`;
    }
  }
  return files;
}

/** The project folder a runner writes for a profile: path -> file contents.
 *  It holds what such a company's repository would show (manifest, infra,
 *  setup scripts, the env vars of its existing tools), and never names the
 *  category or any vendor in it, so it can't steer the answer directly. */
export function profileWorkspaceFiles(p: StackProfile): Record<string, string> {
  const [primary, ...secondary] = p.cloud;
  const env = p.tools.flatMap((t) => TOOL_CATALOG[t].env.map((name) => `${name}=`));
  return {
    "README.md": `# App\n\nThe company's main web application.\n\nSee \`scripts/\` for developer setup and \`infra/\` for deployment.\n`,
    ...manifest(p),
    ...infra(primary, true),
    ...Object.assign({}, ...secondary.map((c) => infra(c, false))),
    ...osFiles(p),
    ".env.example": env.join("\n") + "\n",
  };
}
