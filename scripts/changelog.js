import { CHANGELOG_I18N } from "./changelog.i18n.js?v=5";
import { SPARROW_CONFIG } from "./config.js?v=2";

const STORAGE_LANG_KEY = "sparrow_lang";
const githubRepoUrl = SPARROW_CONFIG.githubRepoUrl.replace(/\/+$/, "");
const githubRepoPath = new URL(githubRepoUrl).pathname.replace(/^\/+|\/+$/g, "");
const githubReleasesApiUrl = new URL(`https://api.github.com/repos/${githubRepoPath}/releases`);
githubReleasesApiUrl.searchParams.set("per_page", "20");
const githubDevelopCommitsApiUrl = new URL(`https://api.github.com/repos/${githubRepoPath}/commits`);
githubDevelopCommitsApiUrl.searchParams.set("sha", "develop");
githubDevelopCommitsApiUrl.searchParams.set("per_page", "100");
const supportedLanguages = Object.keys(CHANGELOG_I18N);
const savedLanguage = localStorage.getItem(STORAGE_LANG_KEY);
const initialLanguage = supportedLanguages.includes(savedLanguage)
  ? savedLanguage
  : navigator.language.toLowerCase().startsWith("de")
    ? "de"
    : "en";
let currentLanguage = initialLanguage;
let releases = [];
let commitsByRelease = new Map();
let loadingState = "loading";

function getNested(object, path) {
  return path.split(".").reduce((value, part) => (value && value[part] !== undefined ? value[part] : null), object);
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
    const releaseLink = document.createElement("a");
    releaseLink.href = release.html_url;
    releaseLink.target = "_blank";
    releaseLink.rel = "noopener noreferrer";
    releaseLink.textContent = release.name || release.tag_name;
    heading.appendChild(releaseLink);
    item.appendChild(heading);

    const date = document.createElement("time");
    date.dateTime = release.published_at;
    date.textContent = new Intl.DateTimeFormat(currentLanguage === "de" ? "de-DE" : "en-US", {
      dateStyle: "medium"
    }).format(new Date(release.published_at));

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
    item.appendChild(metadata);

    const commits = commitsByRelease.get(release.tag_name) || [];
    if (commits.length > 0) {
      const notes = document.createElement("details");
      notes.className = "changelog-release-notes";
      const summary = document.createElement("summary");
      summary.textContent = dictionary.developCommits.replace("{count}", String(commits.length));
      const commitList = document.createElement("ul");
      commits.forEach((commit) => {
        const commitItem = document.createElement("li");
        const commitLink = document.createElement("a");
        const [subject, ...descriptionLines] = commit.commit.message.split(/\r?\n/);
        const firstDescription = descriptionLines.find((line) => line.trim())?.trim().replace(/^[-*]\s+/, "");
        const title = /^(feature|bugfix|release|hotfix|chore)\//i.test(subject) && firstDescription
          ? firstDescription
          : subject;
        commitLink.href = commit.html_url;
        commitLink.target = "_blank";
        commitLink.rel = "noopener noreferrer";
        commitLink.textContent = title;
        commitItem.appendChild(commitLink);

        const author = commit.author?.login
          ? `@${commit.author.login}`
          : commit.commit.author?.name;
        if (author || commit.sha) {
          commitItem.append(" ");
          const metadata = document.createElement("small");
          metadata.className = "changelog-commit-meta";
          metadata.textContent = [
            author ? `by ${author}` : null,
            commit.sha ? commit.sha.slice(0, 7) : null
          ].filter(Boolean).join(" in ");
          commitItem.appendChild(metadata);
        }
        commitList.appendChild(commitItem);
      });
      notes.append(summary, commitList);
      item.appendChild(notes);
    } else {
      const noCommits = document.createElement("p");
      noCommits.className = "changelog-no-commits";
      noCommits.textContent = dictionary.noDevelopCommits;
      item.appendChild(noCommits);
    }
    entryList.appendChild(item);
  });
}

function applyLanguage(language) {
  currentLanguage = language;
  const dictionary = CHANGELOG_I18N[language];
  document.documentElement.lang = language;
  document.title = dictionary.pageTitle;
  document.querySelector('meta[name="description"]').setAttribute("content", dictionary.metaDescription);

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

function isValidRelease(release) {
  if (
    !release ||
    typeof release !== "object" ||
    release.draft ||
    typeof release.tag_name !== "string" ||
    typeof release.html_url !== "string" ||
    typeof release.published_at !== "string" ||
    Number.isNaN(Date.parse(release.published_at))
  ) {
    return false;
  }

  try {
    const url = new URL(release.html_url);
    return url.protocol === "https:" && url.hostname === "github.com";
  } catch {
    return false;
  }
}

function isValidCommit(commit) {
  if (
    !commit ||
    typeof commit !== "object" ||
    typeof commit.sha !== "string" ||
    typeof commit.html_url !== "string" ||
    typeof commit.commit?.message !== "string" ||
    typeof commit.commit?.committer?.date !== "string" ||
    Number.isNaN(Date.parse(commit.commit.committer.date))
  ) {
    return false;
  }

  try {
    const url = new URL(commit.html_url);
    return url.protocol === "https:" && url.hostname === "github.com";
  } catch {
    return false;
  }
}

function isMergeCommit(commit) {
  return (
    (Array.isArray(commit.parents) && commit.parents.length > 1) ||
    /^merge\b/i.test(commit.commit.message.trim())
  );
}

async function fetchGitHubPages(apiUrl, resourceName) {
  const results = [];
  let page = 1;
  let pageData;

  do {
    const pageUrl = new URL(apiUrl);
    pageUrl.searchParams.set("page", String(page));
    const response = await fetch(pageUrl, {
      headers: { Accept: "application/vnd.github+json" }
    });
    if (!response.ok) {
      throw new Error(`GitHub ${resourceName} API returned HTTP ${response.status}`);
    }

    pageData = await response.json();
    if (!Array.isArray(pageData)) {
      throw new Error(`GitHub ${resourceName} API returned an unexpected response`);
    }
    results.push(...pageData);
    page += 1;
  } while (pageData.length === 100);

  return results;
}

function groupCommitsByRelease(commits, releaseList) {
  const chronologicalReleases = [...releaseList].sort(
    (left, right) => Date.parse(left.published_at) - Date.parse(right.published_at)
  );
  const groupedCommits = new Map();

  chronologicalReleases.forEach((release, index) => {
    const start = index > 0 ? Date.parse(chronologicalReleases[index - 1].published_at) : null;
    const end = Date.parse(release.published_at);
    groupedCommits.set(
      release.tag_name,
      commits.filter((commit) => {
        const date = Date.parse(commit.commit.committer.date);
        return (start === null || date > start) && date <= end;
      })
    );
  });

  return groupedCommits;
}

async function loadReleases() {
  try {
    const response = await fetch(githubReleasesApiUrl, {
      headers: { Accept: "application/vnd.github+json" }
    });
    if (!response.ok) {
      throw new Error(`GitHub Releases API returned HTTP ${response.status}`);
    }

    const data = await response.json();
    if (!Array.isArray(data)) {
      throw new Error("GitHub Releases API returned an unexpected response");
    }

    releases = data
      .filter(isValidRelease)
      .sort((left, right) => Date.parse(right.published_at) - Date.parse(left.published_at));

    if (releases.length > 0) {
      const commitsUrl = new URL(githubDevelopCommitsApiUrl);
      commitsUrl.searchParams.set("until", releases[0].published_at);
      const commitData = await fetchGitHubPages(commitsUrl, "commits");
      const commits = commitData.filter(isValidCommit).filter((commit) => !isMergeCommit(commit));
      commitsByRelease = groupCommitsByRelease(commits, releases);
    }

    loadingState = "loaded";
  } catch (error) {
    loadingState = "error";
    releases = [];
    commitsByRelease = new Map();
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
