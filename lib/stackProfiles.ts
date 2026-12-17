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
export type ProfileLanguage = "dotnet" | "node" | "python" | "go" | "php" | "dart" | "swift" | "kotlin";
/** SC-12: the framework a client-specific setup is built on (app, front-end or AI framework). */
export type ProfileFramework =
  | "react-native"
  | "flutter"
  | "ios-native"
  | "android-native"
  | "unity"
  | "nextjs-react"
  | "vue"
  | "plain-html"
  | "langchain"
  | "llamaindex"
  | "crewai"
  | "plain-llm-sdk";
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
  /** SC-12: the project is built on this framework instead of the language's default manifest. */
  framework?: ProfileFramework;
  /** SC-12: only these clients run and show this profile; unset = every client. */
  clients?: string[];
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
  // SC-12: client-specific setups. Each only runs and shows for its client.
  {
    id: "app-react-native-v1",
    name: "React Native app team",
    os: ["macos"],
    cloud: ["aws"],
    tools: ["github", "slack", "jira"],
    language: "node",
    size: "startup",
    framework: "react-native",
    clients: ["appsflyer"],
    why_common: "One codebase for iOS and Android; the most common cross-platform choice.",
    origin: "proposed",
  },
  {
    id: "app-flutter-v1",
    name: "Flutter app team",
    os: ["macos"],
    cloud: ["gcp"],
    tools: ["github", "slack", "linear"],
    language: "dart",
    size: "startup",
    framework: "flutter",
    clients: ["appsflyer"],
    why_common: "Cross-platform apps on Flutter, often with Firebase on GCP.",
    origin: "proposed",
  },
  {
    id: "app-ios-native-v1",
    name: "Native iOS team",
    os: ["macos"],
    cloud: ["aws"],
    tools: ["github", "slack", "jira"],
    language: "swift",
    size: "smb",
    framework: "ios-native",
    clients: ["appsflyer"],
    why_common: "Swift and SwiftUI apps built in Xcode.",
    origin: "proposed",
  },
  {
    id: "app-android-native-v1",
    name: "Native Android team",
    os: ["linux", "macos"],
    cloud: ["gcp"],
    tools: ["github", "slack", "jira"],
    language: "kotlin",
    size: "smb",
    framework: "android-native",
    clients: ["appsflyer"],
    why_common: "Kotlin apps built in Android Studio.",
    origin: "proposed",
  },
  {
    id: "app-unity-v1",
    name: "Unity game studio",
    os: ["windows"],
    cloud: ["aws"],
    tools: ["github", "slack", "jira"],
    language: "dotnet",
    size: "smb",
    framework: "unity",
    clients: ["appsflyer"],
    why_common: "Mobile games built in Unity, shipped to both app stores.",
    origin: "proposed",
  },
  {
    id: "web-nextjs-v1",
    name: "React / Next.js web team",
    os: ["macos"],
    cloud: ["aws"],
    tools: ["github", "slack", "linear"],
    language: "node",
    size: "startup",
    framework: "nextjs-react",
    clients: ["uploadcare"],
    why_common: "The most common front-end stack for new web apps.",
    origin: "proposed",
  },
  {
    id: "web-vue-v1",
    name: "Vue web team",
    os: ["macos", "windows"],
    cloud: ["gcp"],
    tools: ["github", "slack", "jira"],
    language: "node",
    size: "smb",
    framework: "vue",
    clients: ["uploadcare"],
    why_common: "Vue apps built with Vite.",
    origin: "proposed",
  },
  {
    id: "web-plain-html-v1",
    name: "Plain HTML site",
    os: ["windows"],
    cloud: ["aws"],
    tools: ["wordpress", "github"],
    language: "node",
    size: "smb",
    framework: "plain-html",
    clients: ["uploadcare"],
    why_common: "Static sites and server-rendered pages with plain JavaScript.",
    origin: "proposed",
  },
  {
    id: "ai-langchain-v1",
    name: "LangChain AI team",
    os: ["macos"],
    cloud: ["aws"],
    tools: ["github", "slack", "notion"],
    language: "python",
    size: "startup",
    framework: "langchain",
    clients: ["cognee"],
    why_common: "Agents and retrieval built on LangChain and LangGraph.",
    origin: "proposed",
  },
  {
    id: "ai-llamaindex-v1",
    name: "LlamaIndex AI team",
    os: ["linux"],
    cloud: ["gcp"],
    tools: ["github", "slack", "notion"],
    language: "python",
    size: "startup",
    framework: "llamaindex",
    clients: ["cognee"],
    why_common: "Knowledge assistants and retrieval built on LlamaIndex.",
    origin: "proposed",
  },
  {
    id: "ai-crewai-v1",
    name: "CrewAI agent team",
    os: ["macos"],
    cloud: ["azure"],
    tools: ["github", "slack", "linear"],
    language: "python",
    size: "startup",
    framework: "crewai",
    clients: ["cognee"],
    why_common: "Multi-agent crews built on CrewAI.",
    origin: "proposed",
  },
  {
    id: "ai-plain-sdk-v1",
    name: "Plain LLM SDK team",
    os: ["linux"],
    cloud: ["aws"],
    tools: ["github", "slack", "linear"],
    language: "python",
    size: "smb",
    framework: "plain-llm-sdk",
    clients: ["cognee"],
    why_common: "Agents written directly against a model provider's SDK, no framework.",
    origin: "proposed",
  },
];

/** Profiles that run and show for a client: every shared one, plus the ones made for it (SC-12).
 *  Without a category, only the shared ones. */
export function activeProfiles(category?: string): StackProfile[] {
  return STACK_PROFILES.filter((p) => !p.retired && (!p.clients || (category !== undefined && p.clients.includes(category))));
}

export function getProfile(id: string): StackProfile | undefined {
  return STACK_PROFILES.find((p) => p.id === id);
}

/** Resolves a runner's --profile value: one id, a comma list, or "all" (every active profile for the category). */
export function resolveProfileArg(value: string, category?: string): StackProfile[] {
  if (value === "all") return activeProfiles(category);
  return value.split(",").map((raw) => {
    const id = raw.trim();
    const profile = getProfile(id);
    if (!profile) throw new Error(`Unknown stack profile "${id}". Known: ${STACK_PROFILES.map((p) => p.id).join(", ")}`);
    return profile;
  });
}

const OS_LABEL: Record<ProfileOs, string> = { windows: "Windows", macos: "macOS", linux: "Linux" };
const CLOUD_LABEL: Record<ProfileCloud, string> = { aws: "AWS", azure: "Azure", gcp: "GCP" };
const LANGUAGE_LABEL: Record<ProfileLanguage, string> = { dotnet: ".NET", node: "Node.js + TypeScript", python: "Python", go: "Go", php: "PHP", dart: "Dart", swift: "Swift", kotlin: "Kotlin" };
export const FRAMEWORK_LABEL: Record<ProfileFramework, string> = {
  "react-native": "React Native",
  flutter: "Flutter",
  "ios-native": "Native iOS (Swift)",
  "android-native": "Native Android (Kotlin)",
  unity: "Unity",
  "nextjs-react": "React / Next.js",
  vue: "Vue",
  "plain-html": "Plain HTML and JavaScript",
  langchain: "LangChain",
  llamaindex: "LlamaIndex",
  crewai: "CrewAI",
  "plain-llm-sdk": "Plain LLM SDK",
};
const SIZE_LABEL: Record<CompanySize, string> = { startup: "Startup", smb: "SMB", "mid-market": "Mid-market", enterprise: "Enterprise" };

/** Display fields for the dashboard, which only gets the profile id from the metrics. */
export function describeProfile(p: StackProfile) {
  return {
    os: p.os.map((o) => OS_LABEL[o]).join(" + "),
    cloud: p.cloud.map((c) => CLOUD_LABEL[c]).join(", "),
    tools: p.tools.map((t) => TOOL_CATALOG[t].label),
    language: p.framework ? `${LANGUAGE_LABEL[p.language]}, ${FRAMEWORK_LABEL[p.framework]}` : LANGUAGE_LABEL[p.language],
    size: SIZE_LABEL[p.size],
  };
}

// ---- workspace files ---------------------------------------------------------

const pkg = (o: object) => JSON.stringify(o, null, 2) + "\n";

/** SC-12: the starter project for a framework setup. Never names a category vendor. */
function frameworkManifest(f: ProfileFramework): Record<string, string> {
  switch (f) {
    case "react-native":
      return {
        "package.json": pkg({ name: "mobile-app", private: true, scripts: { android: "react-native run-android", ios: "react-native run-ios" }, dependencies: { react: "18.3.1", "react-native": "0.76.5", "@react-navigation/native": "^7.0.0" }, devDependencies: { typescript: "^5.6.0" } }),
        "App.tsx": `import { SafeAreaView, Text } from "react-native";\n\nexport default function App() {\n  return (\n    <SafeAreaView>\n      <Text>Home</Text>\n    </SafeAreaView>\n  );\n}\n`,
        "ios/Podfile": `platform :ios, '15.0'\ntarget 'MobileApp' do\n  use_react_native!\nend\n`,
        "android/app/build.gradle": `apply plugin: "com.android.application"\napply plugin: "com.facebook.react"\nandroid {\n  namespace "com.example.mobileapp"\n  defaultConfig { minSdkVersion 24 }\n}\n`,
      };
    case "flutter":
      return {
        "pubspec.yaml": `name: mobile_app\ndescription: The company's mobile app.\nenvironment:\n  sdk: ">=3.4.0 <4.0.0"\ndependencies:\n  flutter:\n    sdk: flutter\n  go_router: ^14.0.0\n`,
        "lib/main.dart": `import 'package:flutter/material.dart';\n\nvoid main() => runApp(const MaterialApp(home: Scaffold(body: Center(child: Text('Home')))));\n`,
      };
    case "ios-native":
      return {
        "Package.swift": `// swift-tools-version:5.10\nimport PackageDescription\n\nlet package = Package(\n  name: "MobileApp",\n  platforms: [.iOS(.v16)],\n  targets: [.target(name: "MobileApp")]\n)\n`,
        "Sources/MobileApp/MobileApp.swift": `import SwiftUI\n\n@main\nstruct MobileApp: App {\n  var body: some Scene { WindowGroup { Text("Home") } }\n}\n`,
      };
    case "android-native":
      return {
        "settings.gradle.kts": `rootProject.name = "MobileApp"\ninclude(":app")\n`,
        "app/build.gradle.kts": `plugins {\n  id("com.android.application")\n  kotlin("android")\n}\nandroid {\n  namespace = "com.example.mobileapp"\n  compileSdk = 35\n  defaultConfig { minSdk = 24 }\n}\n`,
        "app/src/main/java/com/example/mobileapp/MainActivity.kt": `package com.example.mobileapp\n\nimport android.app.Activity\n\nclass MainActivity : Activity()\n`,
      };
    case "unity":
      return {
        "ProjectSettings/ProjectVersion.txt": `m_EditorVersion: 2022.3.40f1\n`,
        "Packages/manifest.json": pkg({ dependencies: { "com.unity.ugui": "1.0.0", "com.unity.purchasing": "4.12.0" } }),
        "Assets/Scripts/GameManager.cs": `using UnityEngine;\n\npublic class GameManager : MonoBehaviour\n{\n    void Start() { }\n}\n`,
      };
    case "nextjs-react":
      return {
        "package.json": pkg({ name: "web", private: true, scripts: { dev: "next dev", build: "next build" }, dependencies: { next: "^15.0.0", react: "^19.0.0", "react-dom": "^19.0.0" }, devDependencies: { typescript: "^5.6.0" } }),
        "app/page.tsx": `export default function Home() {\n  return <main>Home</main>;\n}\n`,
      };
    case "vue":
      return {
        "package.json": pkg({ name: "web", private: true, type: "module", scripts: { dev: "vite", build: "vite build" }, dependencies: { vue: "^3.5.0", "vue-router": "^4.4.0" }, devDependencies: { vite: "^5.4.0", "@vitejs/plugin-vue": "^5.1.0" } }),
        "src/App.vue": `<template>\n  <main>Home</main>\n</template>\n`,
        "src/main.js": `import { createApp } from "vue";\nimport App from "./App.vue";\n\ncreateApp(App).mount("#app");\n`,
      };
    case "plain-html":
      return {
        "index.html": `<!doctype html>\n<html lang="en">\n  <head><meta charset="utf-8"><title>App</title></head>\n  <body>\n    <main id="app">Home</main>\n    <script src="js/app.js"></script>\n  </body>\n</html>\n`,
        "js/app.js": `document.getElementById("app").dataset.ready = "true";\n`,
      };
    case "langchain":
      return {
        "pyproject.toml": `[project]\nname = "agent"\nversion = "0.1.0"\nrequires-python = ">=3.11"\ndependencies = ["langchain>=0.3", "langgraph>=0.2", "langchain-openai>=0.2"]\n`,
        "agent/graph.py": `from langgraph.graph import StateGraph\n\n# The support agent's graph.\n`,
      };
    case "llamaindex":
      return {
        "pyproject.toml": `[project]\nname = "agent"\nversion = "0.1.0"\nrequires-python = ">=3.11"\ndependencies = ["llama-index>=0.11", "llama-index-llms-openai>=0.2"]\n`,
        "agent/index.py": `from llama_index.core import VectorStoreIndex\n\n# The knowledge assistant's index.\n`,
      };
    case "crewai":
      return {
        "pyproject.toml": `[project]\nname = "agent"\nversion = "0.1.0"\nrequires-python = ">=3.11"\ndependencies = ["crewai>=0.80", "crewai-tools>=0.17"]\n`,
        "agent/crew.py": `from crewai import Agent, Crew\n\n# The research crew.\n`,
      };
    case "plain-llm-sdk":
      return {
        "pyproject.toml": `[project]\nname = "agent"\nversion = "0.1.0"\nrequires-python = ">=3.11"\ndependencies = ["anthropic>=0.40", "openai>=1.50"]\n`,
        "agent/main.py": `import anthropic\n\nclient = anthropic.Anthropic()\n`,
      };
  }
}

function manifest(p: StackProfile): Record<string, string> {
  if (p.framework) return frameworkManifest(p.framework);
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
    case "dart":
    case "swift":
    case "kotlin":
      // Only used by framework setups, which return above.
      return {};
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
