import assert from "node:assert/strict";
import test from "node:test";
import {
  computeRegistryCoverage,
  findPackageOwner,
  installCommand,
  parseRegistryUrl,
  readPackageInventory,
  type RegistryEntity,
} from "./registries";

const cloudinary: RegistryEntity = {
  id: "cloudinary",
  name: "Cloudinary",
  role: "brand",
  aliases: ["cloudinary", "@cloudinary/react", "cloudinary npm"],
  packages: { npm: ["cloudinary", "@cloudinary/react"], pypi: ["cloudinary"], crates: ["cloudinary"], github: ["cloudinary"] },
};
const imagekit: RegistryEntity = { id: "imagekit", name: "ImageKit", role: "competitor", aliases: ["imagekit", "imagekitio"], packages: {} };
const mux: RegistryEntity = { id: "mux", name: "Mux", role: "competitor", aliases: ["mux"], packages: { github: ["muxinc"] } };
const ENTITIES = [cloudinary, imagekit, mux];

test("registry URLs resolve to the registry and the package", () => {
  const cases: [string, string | null, string | null][] = [
    ["https://www.npmjs.com/package/cloudinary", "npm", "cloudinary"],
    ["https://www.npmjs.com/package/@mux/mux-node?activeTab=readme", "npm", "@mux/mux-node"],
    ["https://registry.npmjs.org/@uppy/tus/latest", "npm", "@uppy/tus"],
    ["https://pypi.org/project/Django-Cloudinary-Storage/", "pypi", "django-cloudinary-storage"],
    ["https://github.com/cloudinary/cloudinary_gem/blob/master/README.md", "github", "cloudinary/cloudinary_gem"],
    ["https://raw.githubusercontent.com/punkpeye/awesome-mcp-servers/main/README.md", "github", "punkpeye/awesome-mcp-servers"],
    ["https://github.com/search?q=mcp+server&type=repositories", "github", null],
    ["https://pub.dev/packages/cloudinary_flutter", "pub", "cloudinary_flutter"],
    ["https://pub.dev/packages?q=mux", "pub", null],
    ["https://rubygems.org/gems/cloudinary", "rubygems", "cloudinary"],
    ["https://crates.io/crates/cloudinary", "crates", "cloudinary"],
    ["https://docs.rs/cloudinary/latest/cloudinary/", "crates", "cloudinary"],
    ["https://pkg.go.dev/github.com/cloudinary/cloudinary-go/v2@v2.7.0", "go", "github.com/cloudinary/cloudinary-go/v2"],
    ["https://www.nuget.org/packages/CloudinaryDotNet/", "nuget", "cloudinarydotnet"],
    ["https://packagist.org/packages/cloudinary/cloudinary_php", "packagist", "cloudinary/cloudinary_php"],
    ["https://central.sonatype.com/artifact/com.cloudinary/cloudinary-http44", "maven", "com.cloudinary:cloudinary-http44"],
    ["https://hub.docker.com/_/nginx", "docker", "nginx"],
    ["https://smithery.ai/server/@cloudinary/mcp", "mcp", "@cloudinary/mcp"],
  ];
  for (const [url, registry, pkg] of cases) {
    assert.deepEqual(parseRegistryUrl(url), { registry, package: pkg }, url);
  }
  assert.equal(parseRegistryUrl("https://cloudinary.com/documentation"), null);
  assert.equal(parseRegistryUrl("https://notgithub.com/cloudinary"), null);
  assert.equal(parseRegistryUrl("not a url"), null);
});

test("packages are attributed from the inventory first, then from the name", () => {
  assert.deepEqual(
    { id: findPackageOwner("npm", "@cloudinary/react", ENTITIES)?.entity.id, via: findPackageOwner("npm", "@cloudinary/react", ENTITIES)?.via },
    { id: "cloudinary", via: "inventory" }
  );
  // An owner listed on GitHub covers all its repositories.
  assert.equal(findPackageOwner("github", "cloudinary/cloudinary-go", ENTITIES)?.via, "inventory");
  assert.equal(findPackageOwner("github", "muxinc/upchunk", ENTITIES)?.entity.id, "mux");
  // Community packages built around a product still count for it.
  const community = findPackageOwner("pypi", "django-cloudinary-storage", ENTITIES);
  assert.equal(community?.entity.id, "cloudinary");
  assert.equal(community?.via, "name");
  assert.equal(findPackageOwner("github", "imagekit-developer/imagekit-go", ENTITIES)?.entity.id, "imagekit");
  // A scope equal to a short name counts, but a short name inside another word doesn't.
  assert.equal(findPackageOwner("npm", "@mux/mux-node", ENTITIES)?.entity.id, "mux");
  assert.equal(findPackageOwner("npm", "multiplexer", ENTITIES), null);
  assert.equal(findPackageOwner("pub", "mux_player", ENTITIES), null);
  assert.equal(findPackageOwner("npm", "sharp", ENTITIES), null);
});

test("coverage counts sessions per registry and separates the brand from rivals", () => {
  const sources = [
    { session_id: "s1", url: "https://www.npmjs.com/package/cloudinary", cited_in_answer: 1 },
    { session_id: "s1", url: "https://www.npmjs.com/package/@cloudinary/react", cited_in_answer: 0 },
    { session_id: "s2", url: "https://www.npmjs.com/package/@imagekit/next", cited_in_answer: 0 },
    { session_id: "s3", url: "https://www.npmjs.com/package/sharp", cited_in_answer: 0 },
    { session_id: "s2", url: "https://pub.dev/packages/mux_player", cited_in_answer: 0 },
    { session_id: "s3", url: "https://cloudinary.com/documentation", cited_in_answer: 1 },
  ];
  const coverage = computeRegistryCoverage(sources, 4, ENTITIES);
  const npm = coverage.registries.find((r) => r.registry === "npm")!;
  assert.equal(npm.n_sessions, 3);
  assert.equal(npm.pct_sessions, 0.75);
  assert.equal(npm.n_pages, 4);
  assert.equal(npm.brand_sessions, 1);
  assert.equal(npm.brand_cited_sessions, 1);
  assert.deepEqual(npm.rivals, [{ entity_id: "imagekit", entity_name: "ImageKit", n_sessions: 1 }]);
  assert.equal(npm.packages.find((p) => p.package === "sharp")?.entity_id, null);
  assert.deepEqual(npm.brand_listed[1], { package: "@cloudinary/react", install: "npm install @cloudinary/react" });
  // Registries the brand publishes to are listed even when no agent opened them.
  const crates = coverage.registries.find((r) => r.registry === "crates")!;
  assert.equal(crates.n_sessions, 0);
  assert.equal(coverage.registries[0].registry, "npm");
});

test("gaps flag rivals found without the brand, unlisted registries and unreached packages", () => {
  const sources = [
    { session_id: "s1", url: "https://pub.dev/packages/mux_player", cited_in_answer: 0 },
    { session_id: "s2", url: "https://www.npmjs.com/package/cloudinary", cited_in_answer: 0 },
  ];
  const coverage = computeRegistryCoverage(sources, 2, ENTITIES);
  assert.ok(coverage.inventory_configured);
  // mux_player has no inventory entry and "mux" is too short to match by name,
  // so pub.dev shows up as a registry with no Cloudinary package listed.
  const kinds = coverage.gaps.map((g) => `${g.registry}:${g.kind}`);
  // Unlisted registries come before published packages nobody reached.
  assert.equal(kinds[0], "pub:not_listed");
  assert.deepEqual(kinds.slice(1).sort(), ["crates:listed_not_reached", "github:listed_not_reached", "pypi:listed_not_reached"]);
  assert.match(coverage.gaps.find((g) => g.registry === "pypi")!.message, /publishes cloudinary on PyPI, but no agent opened PyPI/);

  const rivalOnly = computeRegistryCoverage(
    [{ session_id: "s1", url: "https://github.com/imagekit-developer/imagekit-go", cited_in_answer: 0 }],
    1,
    ENTITIES
  );
  const github = rivalOnly.gaps.find((g) => g.registry === "github");
  assert.equal(github?.kind, "rival_found_brand_missed");
  assert.match(github!.message, /ImageKit on GitHub in 1 session, but never a Cloudinary package/);
});

test("without an inventory only the rival gap is reported", () => {
  const plain = ENTITIES.map((e) => ({ ...e, packages: {} }));
  const coverage = computeRegistryCoverage(
    [
      { session_id: "s1", url: "https://pypi.org/project/imagekitio/", cited_in_answer: 0 },
      { session_id: "s2", url: "https://pub.dev/packages/video_player", cited_in_answer: 0 },
    ],
    2,
    plain
  );
  assert.equal(coverage.inventory_configured, false);
  assert.deepEqual(coverage.gaps.map((g) => g.kind), ["rival_found_brand_missed"]);
});

test("the inventory reader keeps known registries and drops anything else", () => {
  assert.deepEqual(readPackageInventory({ npm: ["cloudinary", " ", 3], unknown: ["x"], pypi: "cloudinary" }), { npm: ["cloudinary"] });
  assert.deepEqual(readPackageInventory(undefined), {});
  assert.deepEqual(readPackageInventory(["npm"]), {});
  assert.equal(installCommand("pypi", "cloudinary"), "pip install cloudinary");
  assert.equal(installCommand("github", "cloudinary"), null);
});
