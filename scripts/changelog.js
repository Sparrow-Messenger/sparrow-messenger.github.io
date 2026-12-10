import { CHANGELOG_I18N } from "./changelog.i18n.js?v=6";
import { SPARROW_CONFIG } from "./config.js?v=2";

const STORAGE_LANG_KEY = "sparrow_lang";
const githubRepoUrl = SPARROW_CONFIG.githubRepoUrl.replace(/\/+$/, "");
const githubRepoPath = new URL(githubRepoUrl).pathname.replace(/^\/+|\/+$/g, "");
const githubApiBaseUrl = `https://api.github.com/repos/${githubRepoPath}`;
const githubReleasesApiUrl = new URL(`${githubApiBaseUrl}/releases`);
githubReleasesApiUrl.searchParams.set("per_page", "20");

const supportedLanguages = Object.keys(CHANGELOG_I18N);
const savedLanguage = localStorage.getItem(STORAGE_LANG_KEY);
const initialLanguage = supportedLanguages.includes(savedLanguage)
  ? savedLanguage
  : navigator.language.toLowerCase().startsWith("de")
    ? "de"
    : "en";

let currentLanguage = initialLanguage;
let releases = [];
let changesByRelease = new Map();
let loadingState = "loading";

function getNested(object, path) {
  return path.split(".").reduce(
    (value, part) => (value && value[part] !== undefined ? value[part] : null),
    object
  );
}

function isSafeGitHubUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "github.com";
  } catch {
    return false;
  }
}

function isValidRelease(release) {
  return Boolean(
    release &&
    typeof release === "object" &&
    !release.draft &&
    typeof release.tag_name === "string" &&
    typeof release.html_url === "string" &&
    isSafeGitHubUrl(release.html_url) &&
    typeof release.published_at === "string" &&
    !Number.isNaN(Date.parse(release.published_at))
  );
}

function isValidCommit(commit) {
  return Boolean(
    commit &&
    typeof commit === "object" &&
    typeof commit.sha === "string" &&
    typeof commit.html_url === "string" &&
    isSafeGitHubUrl(commit.html_url) &&
    typeof commit.commit?.message === "string"
  );
}

function isMergeCommit(commit) {
  const subject = commit.commit.message.split(/\r?\n/, 1)[0].trim();
  return (
    (Array.isArray(commit.parents) && commit.parents.length > 1) ||
    /^merge\b/i.test(subject)
  );
}

async function fetchGitHubJson(url, resourceName) {
  const response = await fetch(url, {
    headers: { Accept: "application/vnd.github+json" }
  });

  if (!response.ok) {
    throw new Error(`GitHub ${resourceName} API returned HTTP ${response.status}`);
  }

  return response.json();
}

async function fetchReleaseChanges(baseTag, headTag) {
  const results = [];
  let page = 1;
  let pageData;

  do {
    const compareUrl = new URL(
      `${githubApiBaseUrl}/compare/${encodeURIComponent(baseTag)}...${encodeURIComponent(headTag)}`
    );
    compareUrl.searchParams.set("per_page", "100");
    compareUrl.searchParams.set("page", String(page));

    const data = await fetchGitHubJson(compareUrl, "Compare");
    if (!data || !Array.isArray(data.commits)) {
      throw new Error(`GitHub Compare API returned an unexpected response for ${headTag}`);
    }

    pageData = data.commits;
    results.push(...pageData);
    page += 1;
  } while (pageData.length === 100);

  return results.filter(isValidCommit).filter((commit) => !isMergeCommit(commit));
}

function getCommitTitle(commit) {
  const [subject, ...descriptionLines] = commit.commit.message.split(/\r?\n/);
  const firstDescription = descriptionLines
    .find((line) => line.trim())
    ?.trim()
    .replace(/^[-*]\s+/, "");

  if (/^(feature|bugfix|release|hotfix|chore)\//i.test(subject) && firstDescription) {
    return firstDescription;
  }

  return subject.trim();
}

function createExternalLink(url, text) {
  const link = document.createElement("a");
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = text;
  return link;
}

function renderEntries(dictionary) {
  const entryList = document.getElementById("changelog-list");
  const status = document.getElementById("changelog-status");
  entryList.replaceChildren();
  entryList.hidden = releases.length === 0;

  if (loadingState === "loading") {
    status.textContent = dictionary.loadingMessage;
    status.hidden = false;
  } else if (loadingState === "error") {
    status.textContent = dictionary.errorMessage;
    status.hidden = false;
  } else if (releases.length === 0) {
    status.textContent = dictionary.emptyMessage;
    status.hidden = false;
  } else {
    status.hidden = true;
  }

  releases.forEach((release) => {
    const item = document.createElement("li");
    item.className = "changelog-entry";

    const heading = document.createElement("h2");
    heading.appendChild(createExternalLink(
      release.html_url,
      release.name || release.tag_name
    ));
    item.appendChild(heading);

    const date = document.createElement("time");
    date.dateTime = release.published_at;
    date.textContent = new Intl.DateTimeFormat(
      currentLanguage === "de" ? "de-DE" : "en-US",
      { dateStyle: "medium" }
    ).format(new Date(release.published_at));

    const metadata = document.createElement("div");
    metadata.className = "changelog-release-meta";

    const tag = document.createElement("code");
    tag.textContent = release.tag_name;
    metadata.append(date, tag);

    if (release.prerelease) {
      const preRelease = document.createElement("span");
      preRelease.textContent = dictionary.preRelease;
      metadata.appendChild(preRelease);
    }

    const changes = changesByRelease.get(release.tag_name);
    if (changes?.compareUrl) {
      metadata.appendChild(createExternalLink(
        changes.compareUrl,
        dictionary.compareLink
      ));
    }

    item.appendChild(metadata);

    const changeList = changes?.commits || [];
    if (changes?.baseTag && changeList.length > 0) {
      const notes = document.createElement("details");
      notes.className = "changelog-release-notes";

      const summary = document.createElement("summary");
      summary.textContent = dictionary.changesSince
        .replace("{count}", String(changeList.length))
        .replace("{tag}", changes.baseTag);

      const list = document.createElement("ul");
      changeList.forEach((commit) => {
        const commitItem = document.createElement("li");
        const commitLink = createExternalLink(commit.html_url, getCommitTitle(commit));
        commitItem.appendChild(commitLink);
        list.appendChild(commitItem);
      });

      notes.append(summary, list);
      item.appendChild(notes);
    } else {
      const noChanges = document.createElement("p");
      noChanges.className = "changelog-no-commits";
      noChanges.textContent = changes?.baseTag
        ? dictionary.noChanges
        : dictionary.noPreviousRelease;
      item.appendChild(noChanges);
    }

    entryList.appendChild(item);
  });
}

function applyLanguage(language) {
  currentLanguage = language;
  const dictionary = CHANGELOG_I18N[language];

  document.documentElement.lang = language;
  document.title = dictionary.pageTitle;
  document.querySelector('meta[name="description"]')
    .setAttribute("content", dictionary.metaDescription);

  document.querySelectorAll("[data-i18n]").forEach((element) => {
    const value = getNested(dictionary, element.dataset.i18n);
    if (typeof value === "string") element.textContent = value;
  });

  document.querySelectorAll("[data-i18n-aria-label]").forEach((element) => {
    const value = getNested(dictionary, element.dataset.i18nAriaLabel);
    if (typeof value === "string") element.setAttribute("aria-label", value);
  });

  document.querySelectorAll("[data-lang]").forEach((button) => {
    const selected = button.dataset.lang === language;
    button.classList.toggle("active", selected);
    button.setAttribute("aria-pressed", String(selected));
  });

  renderEntries(dictionary);
  localStorage.setItem(STORAGE_LANG_KEY, language);
}

async function loadReleases() {
  try {
    const data = await fetchGitHubJson(githubReleasesApiUrl, "Releases");
    if (!Array.isArray(data)) {
      throw new Error("GitHub Releases API returned an unexpected response");
    }

    const chronologicalReleases = data
      .filter(isValidRelease)
      .sort((left, right) => Date.parse(left.published_at) - Date.parse(right.published_at));

    // Compare each release tag with the immediately preceding published release tag.
    // Publication timestamps and develop-branch commit dates are deliberately not used
    // to decide which changes belong to a release.
    const comparisons = chronologicalReleases.slice(1).map(async (release, index) => {
      const previousRelease = chronologicalReleases[index];
      const commits = await fetchReleaseChanges(
        previousRelease.tag_name,
        release.tag_name
      );

      return [
        release.tag_name,
        {
          baseTag: previousRelease.tag_name,
          compareUrl: `${githubRepoUrl}/compare/${encodeURIComponent(previousRelease.tag_name)}...${encodeURIComponent(release.tag_name)}`,
          commits
        }
      ];
    });

    const comparisonResults = await Promise.all(comparisons);
    changesByRelease = new Map(comparisonResults);
    releases = chronologicalReleases.reverse();
    loadingState = "loaded";
  } catch (error) {
    loadingState = "error";
    releases = [];
    changesByRelease = new Map();
    console.error("Could not load GitHub changelog data.", error);
  }

  renderEntries(CHANGELOG_I18N[currentLanguage]);
}

document.querySelectorAll("[data-lang]").forEach((button) => {
  button.addEventListener("click", () => applyLanguage(button.dataset.lang));
});

document.getElementById("all-releases-link").href = `${githubRepoUrl}/releases`;

const menuToggle = document.getElementById("menu-toggle");
const mobileNav = document.getElementById("mobile-nav");

menuToggle.addEventListener("click", () => {
  const isOpen = mobileNav.classList.toggle("open");
  menuToggle.setAttribute("aria-expanded", String(isOpen));
});

mobileNav.querySelectorAll("a").forEach((link) => {
  link.addEventListener("click", () => {
    mobileNav.classList.remove("open");
    menuToggle.setAttribute("aria-expanded", "false");
  });
});

applyLanguage(initialLanguage);
loadReleases();
