require('dotenv').config();
const express = require('express');
const axios = require('axios');
const mongoose = require('mongoose');
const cors = require('cors');
const { GoogleGenerativeAI } = require("@google/generative-ai");

const app = express();
app.use(cors());
app.use(express.json());

const port = process.env.PORT || 5000;
const MONGO_URI = "mongodb://127.0.0.1:27017/db";

// Optional GitHub token to avoid rate limits
const GITHUB_TOKEN = process.env.GITHUB_TOKEN;

// Initialize Gemini client
const genAI = new GoogleGenerativeAI(process.env.GOOGLE_API_KEY);

mongoose.connect(MONGO_URI, { useNewUrlParser: true, useUnifiedTopology: true })
  .then(() => console.log('MongoDB connected'))
  .catch(err => console.error(err));

const SearchSchema = new mongoose.Schema({
  username: String,
  profile: Object,
  repos: [Object],
  cachedAt: { type: Date, default: Date.now }
});
const Search = mongoose.model('Search', SearchSchema);

// Summarize repo using Gemini
async function summarizeRepo(repo, readmeText) {
  const prompt = `
Analyze the following GitHub repository:

Name: ${repo.full_name}
Description: ${repo.description || "No description"}
Primary Language: ${repo.language || "Unknown"}
Topics: ${(repo.topics || []).join(", ")}

README Content:
${readmeText.substring(0, 3000)}

Provide a short structured summary in this format:

Problem: <problem being solved>
Technologies: <languages, frameworks, libraries>
Methods: <approach or techniques used>
  `;

  try {
    console.log(`Calling Gemini for repo: ${repo.full_name}`);
    const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" });
    const result = await model.generateContent(prompt);
    const summary = result.response.text();
    console.log("Summary received:", summary);
    return summary;
  } catch (err) {
    console.error("Gemini error for repo", repo.name, err.message);
    return repo.description || "No description available.";
  }
}

// Test endpoint for Gemini
app.get('/api/test-gemini', async (req, res) => {
  try {
    const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" });
    const result = await model.generateContent(
      "Summarize a GitHub repository that builds a todo app in React."
    );
    res.json({ result: result.response.text() });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Gemini test failed" });
  }
});

app.get('/api/search/:username', async (req, res) => {
  const { username } = req.params;
  const oneHourAgo = new Date(Date.now() - 3600 * 1000);

  let record = await Search.findOne({ username, cachedAt: { $gt: oneHourAgo } });
  if (record) {
    console.log("Returning cached data for", username);
    return res.json({ profile: record.profile, repos: record.repos, cached: true });
  }

  try {
    const githubHeaders = GITHUB_TOKEN
      ? { Authorization: `token ${GITHUB_TOKEN}` }
      : {};

    console.log(`Fetching GitHub profile and repos for ${username}`);
    const [userRes, repoRes] = await Promise.all([
      axios.get(`https://api.github.com/users/${username}`, { headers: githubHeaders }),
      axios.get(`https://api.github.com/users/${username}/repos?per_page=100`, { headers: githubHeaders })
    ]);

    const profile = userRes.data;
    let repos = repoRes.data;

    // Top 5 repos by stars
    repos = repos.sort((a, b) => b.stargazers_count - a.stargazers_count).slice(0, 5);

    const reposWithSummaries = await Promise.all(
      repos.map(async (repo) => {
        let summary = repo.description || "No description available.";
        try {
          const readmeRes = await axios.get(
            `https://api.github.com/repos/${username}/${repo.name}/readme`,
            { headers: { ...githubHeaders, Accept: 'application/vnd.github.v3.raw' } }
          );
          const readme = readmeRes.data;
          summary = await summarizeRepo(repo, readme);
        } catch (err) {
          console.warn(`README not found or fetch failed for ${repo.name}, using description.`);
        }

        return { ...repo, summary };
      })
    );

    await Search.findOneAndUpdate(
      { username },
      { profile, repos: reposWithSummaries, cachedAt: new Date() },
      { upsert: true, new: true }
    );

    res.json({ profile, repos: reposWithSummaries, cached: false });
  } catch (error) {
    console.error("Error fetching user:", error.message);
    res.status(404).json({ error: 'User not found' });
  }
});

app.listen(port, () => console.log(`Server running on port ${port}`));




















// require('dotenv').config();
// const express = require('express');
// const axios = require('axios');
// const mongoose = require('mongoose');
// const cors = require('cors');

// const app = express();
// app.use(cors());
// app.use(express.json());

// const port = process.env.PORT || 5000;
// const MONGO_URI = "mongodb://127.0.0.1:27017/db"

// mongoose.connect(MONGO_URI, { useNewUrlParser: true, useUnifiedTopology: true })
//   .then(() => console.log('MongoDB connected'))
//   .catch(err => console.error(err));

// const SearchSchema = new mongoose.Schema({
//   username: String,
//   profile: Object,
//   repos: [Object],
//   cachedAt: { type: Date, default: Date.now }
// });
// const Search = mongoose.model('Search', SearchSchema);

// app.get('/api/search/:username', async (req, res) => {
//   const { username } = req.params;
//   const oneHourAgo = new Date(Date.now() - 3600 * 1000);

//   let record = await Search.findOne({ username, cachedAt: { $gt: oneHourAgo } });
//   if (record) {
//     return res.json({ profile: record.profile, repos: record.repos, cached: true });
//   }

//   try {
//     const [userRes, repoRes] = await Promise.all([
//       axios.get(`https://api.github.com/users/${username}`),
//       axios.get(`https://api.github.com/users/${username}/repos?per_page=100`)
//     ]);
//     const profile = userRes.data;
//     const repos = repoRes.data;
//     await Search.findOneAndUpdate(
//       { username },
//       { profile, repos, cachedAt: new Date() },
//       { upsert: true, new: true }
//     );
//     res.json({ profile, repos, cached: false });
//   } catch (error) {
//     res.status(404).json({ error: 'User not found' });
//   }
// });

// app.listen(port, () => console.log(`Server running on port ${port}`));


