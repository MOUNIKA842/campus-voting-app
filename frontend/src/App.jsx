import { useEffect, useState } from "react";
import { apiRequest } from "./api";

const EMAIL_REGEX = /^[nN]\d{6}@rguktn\.ac\.in$/;
const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;

export default function App() {
  const [token, setToken] = useState(() => localStorage.getItem("token"));
  const [user, setUser] = useState(null);
  const [candidates, setCandidates] = useState([]);
  const [electionOpen, setElectionOpen] = useState(true);
  const [stats, setStats] = useState(null);
  const [mode, setMode] = useState("login"); // "login" | "register"
  const [form, setForm] = useState({ fullName: "", email: "", password: "" });
  const [candidateForm, setCandidateForm] = useState({
    name: "",
    party_or_role: "",
    description: "",
  });
  const [imageFile, setImageFile] = useState(null);
  const [brokenImages, setBrokenImages] = useState({});
  const [editingId, setEditingId] = useState(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  // Restore session on refresh
  useEffect(() => {
    if (!token) return;
    let active = true;

    async function loadSession() {
      try {
        const [{ user: me }, data] = await Promise.all([
          apiRequest("/auth/me", {}, token),
          apiRequest("/candidates", {}, token),
        ]);
        if (!active) return;
        setUser({ ...me, hasVoted: data.hasVoted });
        setCandidates(data.candidates);
        setElectionOpen(data.electionOpen);
        setStats(data.stats || null);
      } catch {
        if (!active) return;
        handleLogout("Your session expired. Please log in again.");
      }
    }

    loadSession();
    return () => {
      active = false;
    };
  }, [token]);

  function handleChange(e) {
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  }

  function handleCandidateChange(e) {
    setCandidateForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  }

  function handleLogout(logoutError = "") {
    localStorage.removeItem("token");
    setToken(null);
    setUser(null);
    setCandidates([]);
    setStats(null);
    setEditingId(null);
    setImageFile(null);
    setBrokenImages({});
    setMessage("");
    setError(typeof logoutError === "string" ? logoutError : "");
  }

  async function refreshCandidates() {
    const data = await apiRequest("/candidates", {}, token);
    setCandidates(data.candidates);
    setBrokenImages({});
    setElectionOpen(data.electionOpen);
    setStats(data.stats || null);
    setUser((prev) => (prev ? { ...prev, hasVoted: data.hasVoted } : prev));
  }

  async function handleAuthSubmit(e) {
    e.preventDefault();
    setError("");
    setMessage("");
    setLoading(true);

    try {
      const normalizedEmail = form.email.trim().toLowerCase();

      if (mode === "register") {
        if (!EMAIL_REGEX.test(normalizedEmail)) {
          setError("Email must be in the format n220640@rguktn.ac.in.");
          setLoading(false);
          return;
        }

        if (!PASSWORD_REGEX.test(form.password)) {
          setError(
            "Password must be at least 8 characters with uppercase, lowercase, number, and special character."
          );
          setLoading(false);
          return;
        }

        const res = await apiRequest("/auth/register", {
          method: "POST",
          body: JSON.stringify({ ...form, email: normalizedEmail }),
        });
        setMessage(res.message || "Registered! Please log in.");
        setMode("login");
        setForm({ fullName: "", email: normalizedEmail, password: "" });
      } else {
        const res = await apiRequest("/auth/login", {
          method: "POST",
          body: JSON.stringify({
            email: normalizedEmail,
            password: form.password,
          }),
        });
        localStorage.setItem("token", res.token);
        setToken(res.token);
        setUser(res.user);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleToggleElection() {
    setError("");
    setMessage("");
    setLoading(true);

    try {
      const res = await apiRequest(
        "/election/status",
        {
          method: "PATCH",
          body: JSON.stringify({ isOpen: !electionOpen }),
        },
        token
      );
      setElectionOpen(res.electionOpen);
      setMessage(res.message);
      await refreshCandidates();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleResetElection() {
    if (
      !window.confirm(
        "Start a new election? This will clear all votes and allow every user to vote again."
      )
    ) {
      return;
    }

    setError("");
    setMessage("");
    setLoading(true);

    try {
      const res = await apiRequest(
        "/election/reset",
        { method: "POST" },
        token
      );
      setElectionOpen(res.electionOpen);
      setMessage(res.message);
      await refreshCandidates();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleCandidateSubmit(e) {
    e.preventDefault();
    setError("");
    setMessage("");
    setLoading(true);

    try {
      const formData = new FormData();
      formData.append("name", candidateForm.name);
      formData.append("party_or_role", candidateForm.party_or_role);
      formData.append("description", candidateForm.description);
      if (imageFile) {
        formData.append("image", imageFile);
      }

      if (editingId) {
        const res = await apiRequest(
          `/candidates/${editingId}`,
          {
            method: "PUT",
            body: formData,
          },
          token
        );
        setCandidates((prev) =>
          prev.map((c) => (c.id === editingId ? res.candidate : c))
        );
        setBrokenImages((prev) => ({ ...prev, [editingId]: false }));
        setMessage(res.message || "Candidate updated.");
      } else {
        const res = await apiRequest(
          "/candidates",
          {
            method: "POST",
            body: formData,
          },
          token
        );
        setCandidates((prev) => [...prev, res.candidate]);
        setMessage(res.message || "Candidate added.");
      }

      setCandidateForm({ name: "", party_or_role: "", description: "" });
      setImageFile(null);
      setEditingId(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function handleStartEdit(candidate) {
    setEditingId(candidate.id);
    setCandidateForm({
      name: candidate.name,
      party_or_role: candidate.party_or_role,
      description: candidate.description || "",
    });
    setImageFile(null);
    setMessage("");
    setError("");
  }

  function handleCancelEdit() {
    setEditingId(null);
    setCandidateForm({ name: "", party_or_role: "", description: "" });
    setImageFile(null);
  }

  async function handleDeleteCandidate(id, name) {
    if (!window.confirm(`Are you sure you want to delete "${name}"?`)) return;

    setError("");
    setMessage("");
    setLoading(true);

    try {
      const res = await apiRequest(
        `/candidates/${id}`,
        { method: "DELETE" },
        token
      );
      setCandidates((prev) => prev.filter((c) => c.id !== id));
      if (editingId === id) handleCancelEdit();
      setMessage(res.message || "Candidate deleted.");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleVote(candidateId, candidateName) {
    if (
      !window.confirm(
        `Confirm your vote for "${candidateName}"? Voting is final.`
      )
    ) {
      return;
    }

    setError("");
    setMessage("");
    setLoading(true);

    try {
      await apiRequest(
        "/vote",
        {
          method: "POST",
          body: JSON.stringify({ candidateId }),
        },
        token
      );
      await refreshCandidates();
      setMessage("Your vote has been recorded. Thank you for voting!");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  const isAdmin = user?.role === "admin";
  const showCounts = isAdmin || !electionOpen;

  const totalVotes =
    stats?.totalVotes ??
    candidates.reduce((sum, c) => sum + (c.vote_count ?? 0), 0);
  const totalUsers = stats?.totalUsers ?? 0;
  const turnoutPct =
    totalUsers > 0
      ? Math.min(100, Math.round((totalVotes / totalUsers) * 100))
      : 0;

  const maxVotes = showCounts
    ? Math.max(0, ...candidates.map((c) => c.vote_count ?? 0))
    : 0;
  const leaders =
    showCounts && maxVotes > 0
      ? candidates.filter((c) => (c.vote_count ?? 0) === maxVotes)
      : [];

  return (
    <div className="min-vh-100 bg-light">
      <nav className="navbar navbar-expand-lg navbar-dark bg-dark">
        <div className="container">
          <span className="navbar-brand fw-semibold">Secure Voting App</span>
          {user && (
            <div className="d-flex align-items-center gap-3 text-light">
              <span className="small">
                {user.fullName}
                {isAdmin && (
                  <span className="badge bg-info text-dark ms-2">Admin</span>
                )}
              </span>
              <button
                className="btn btn-outline-light btn-sm"
                onClick={() => handleLogout()}
              >
                Logout
              </button>
            </div>
          )}
        </div>
      </nav>

      <main className="container py-5">
        {error && <div className="alert alert-danger">{error}</div>}
        {message && <div className="alert alert-success">{message}</div>}

        {!user ? (
          <div className="row justify-content-center">
            <div className="col-md-5">
              <div className="card shadow-sm border-0">
                <div className="card-body p-4">
                  <h4 className="card-title mb-3 text-center">
                    {mode === "login" ? "Login to Vote" : "Create Account"}
                  </h4>

                  <form onSubmit={handleAuthSubmit}>
                    {mode === "register" && (
                      <div className="mb-3">
                        <label className="form-label">Full Name</label>
                        <input
                          type="text"
                          name="fullName"
                          className="form-control"
                          value={form.fullName}
                          onChange={handleChange}
                          required
                        />
                      </div>
                    )}

                    <div className="mb-3">
                      <label className="form-label">Email</label>
                      <input
                        type="email"
                        name="email"
                        className="form-control"
                        placeholder="n220640@rguktn.ac.in"
                        value={form.email}
                        onChange={handleChange}
                        required
                      />
                    </div>

                    <div className="mb-3">
                      <label className="form-label">Password</label>
                      <input
                        type="password"
                        name="password"
                        className="form-control"
                        value={form.password}
                        onChange={handleChange}
                        minLength={8}
                        required
                      />
                    </div>

                    <button
                      type="submit"
                      className="btn btn-primary w-100"
                      disabled={loading}
                    >
                      {loading
                        ? "Please wait..."
                        : mode === "login"
                        ? "Login"
                        : "Register"}
                    </button>
                  </form>

                  <div className="text-center mt-3">
                    <button
                      type="button"
                      className="btn btn-link btn-sm text-decoration-none"
                      onClick={() => {
                        setError("");
                        setMessage("");
                        setMode(mode === "login" ? "register" : "login");
                      }}
                    >
                      {mode === "login"
                        ? "Need an account? Register"
                        : "Already have an account? Login"}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <>
            {isAdmin && (
              <div className="card shadow-sm border-0 mb-4">
                <div className="card-body">
                  <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                    <h5 className="card-title mb-0">
                      Admin Controls —{" "}
                      {editingId ? "Edit Candidate" : "Add Candidate"}
                    </h5>
                    <div className="d-flex flex-wrap align-items-center gap-2">
                      <span
                        className={`badge ${
                          electionOpen ? "bg-success" : "bg-secondary"
                        }`}
                      >
                        Election: {electionOpen ? "OPEN" : "CLOSED"}
                      </span>
                      <button
                        type="button"
                        className={`btn btn-sm ${
                          electionOpen
                            ? "btn-outline-danger"
                            : "btn-outline-success"
                        }`}
                        disabled={loading}
                        onClick={handleToggleElection}
                      >
                        {electionOpen ? "Close Election" : "Reopen Election"}
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline-warning btn-sm"
                        disabled={loading}
                        onClick={handleResetElection}
                      >
                        Start New Election
                      </button>
                    </div>
                  </div>

                  <form onSubmit={handleCandidateSubmit} className="row g-3">
                    <div className="col-md-4">
                      <input
                        type="text"
                        name="name"
                        className="form-control"
                        placeholder="Candidate Name"
                        value={candidateForm.name}
                        onChange={handleCandidateChange}
                        required
                      />
                    </div>
                    <div className="col-md-4">
                      <input
                        type="text"
                        name="party_or_role"
                        className="form-control"
                        placeholder="Party or Role (e.g., President)"
                        value={candidateForm.party_or_role}
                        onChange={handleCandidateChange}
                        required
                      />
                    </div>
                    <div className="col-md-4">
                      <input
                        type="text"
                        name="description"
                        className="form-control"
                        placeholder="Short description (optional)"
                        value={candidateForm.description}
                        onChange={handleCandidateChange}
                      />
                    </div>
                    <div className="col-md-6">
                      <input
                        type="file"
                        accept="image/*"
                        className="form-control"
                        onChange={(e) =>
                          setImageFile(e.target.files?.[0] || null)
                        }
                      />
                    </div>
                    <div className="col-12 d-flex gap-2">
                      <button
                        type="submit"
                        className="btn btn-success btn-sm"
                        disabled={loading}
                      >
                        {editingId ? "Save Changes" : "Add Candidate"}
                      </button>
                      {editingId && (
                        <button
                          type="button"
                          className="btn btn-outline-secondary btn-sm"
                          onClick={handleCancelEdit}
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                  </form>
                </div>
              </div>
            )}

            <div className="d-flex justify-content-between align-items-center mb-4">
              <div>
                <h3 className="mb-1">Candidates</h3>
                <p className="text-muted mb-0">
                  {!electionOpen
                    ? "The election is closed. Final results are now visible."
                    : user.hasVoted
                    ? "You have cast your vote. Results will be shown after the election closes."
                    : "Select one candidate below. Voting is final."}
                </p>
              </div>
              <div className="d-flex gap-2">
                {!electionOpen && (
                  <span className="badge bg-secondary fs-6">
                    Election Closed
                  </span>
                )}
                <span
                  className={`badge fs-6 ${
                    user.hasVoted ? "bg-success" : "bg-warning text-dark"
                  }`}
                >
                  {user.hasVoted ? "Vote Cast" : "Not Voted Yet"}
                </span>
              </div>
            </div>

            {showCounts && candidates.length > 0 && (
              <div className="row g-3 mb-4">
                <div className="col-md-4">
                  <div className="card border-0 shadow-sm h-100">
                    <div className="card-body">
                      <div className="text-muted small">Total Votes Cast</div>
                      <div className="fs-3 fw-bold">{totalVotes}</div>
                    </div>
                  </div>
                </div>

                <div className="col-md-4">
                  <div className="card border-0 shadow-sm h-100">
                    <div className="card-body">
                      <div className="text-muted small">Voter Turnout</div>
                      <div className="fs-3 fw-bold">
                        {totalUsers > 0 ? `${turnoutPct}%` : "—"}
                      </div>
                      {totalUsers > 0 && (
                        <div className="small text-muted">
                          {totalVotes} of {totalUsers} registered voters
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <div className="col-md-4">
                  <div className="card border-0 shadow-sm h-100">
                    <div className="card-body">
                      <div className="text-muted small">
                        {electionOpen ? "Current Leader" : "Winner"}
                      </div>
                      <div className="fs-5 fw-bold">
                        {leaders.length === 0
                          ? "No votes yet"
                          : leaders.length === 1
                          ? leaders[0].name
                          : `Tie (${leaders.map((l) => l.name).join(", ")})`}
                      </div>
                      {leaders.length > 0 && (
                        <div className="small text-muted">{maxVotes} votes</div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {candidates.length === 0 ? (
              <div className="alert alert-info">
                No candidates found yet.{" "}
                {isAdmin
                  ? "Use the Admin form above to add one."
                  : "Check back once an admin adds candidates."}
              </div>
            ) : (
              <div className="row g-4">
                {candidates.map((c) => {
                  const hasVotes = (c.vote_count ?? 0) > 0;
                  const showImage = Boolean(c.image_url) && !brokenImages[c.id];
                  const votePct =
                    totalVotes > 0
                      ? Math.round(((c.vote_count ?? 0) / totalVotes) * 100)
                      : 0;

                  return (
                    <div className="col-md-4" key={c.id}>
                      <div className="card h-100 shadow-sm border-0 overflow-hidden">
                        {showImage ? (
                          <img
                            src={c.image_url}
                            alt={c.name}
                            className="card-img-top"
                            style={{ height: "200px", objectFit: "cover" }}
                            onError={() =>
                              setBrokenImages((prev) => ({
                                ...prev,
                                [c.id]: true,
                              }))
                            }
                          />
                        ) : (
                          c.image_url && (
                            <div className="bg-light text-muted small text-center py-2 border-bottom">
                              Image unavailable
                            </div>
                          )
                        )}
                        <div className="card-body d-flex flex-column">
                          <h5 className="card-title">{c.name}</h5>
                          <h6 className="card-subtitle mb-2 text-muted">
                            {c.party_or_role}
                          </h6>
                          <p className="card-text flex-grow-1">
                            {c.description}
                          </p>

                          {showCounts && (
                            <div className="mb-3">
                              <div className="d-flex justify-content-between small text-muted mb-1">
                                <span>Vote share</span>
                                <span>{votePct}%</span>
                              </div>
                              <div
                                className="progress"
                                style={{ height: "8px" }}
                              >
                                <div
                                  className={`progress-bar ${
                                    leaders.some((l) => l.id === c.id)
                                      ? "bg-success"
                                      : "bg-primary"
                                  }`}
                                  style={{ width: `${votePct}%` }}
                                />
                              </div>
                            </div>
                          )}

                          <div className="d-flex justify-content-between align-items-center mt-3">
                            <span className="fw-semibold">
                              {showCounts
                                ? `Votes: ${c.vote_count ?? 0}`
                                : "Votes hidden until closed"}
                            </span>
                            <button
                              className="btn btn-primary btn-sm"
                              disabled={!electionOpen || user.hasVoted || loading}
                              onClick={() => handleVote(c.id, c.name)}
                            >
                              {!electionOpen
                                ? "Closed"
                                : user.hasVoted
                                ? "Voted"
                                : "Vote"}
                            </button>
                          </div>

                          {isAdmin && (
                            <div className="d-flex gap-2 mt-3 pt-3 border-top">
                              <button
                                type="button"
                                className="btn btn-outline-primary btn-sm"
                                onClick={() => handleStartEdit(c)}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                className="btn btn-outline-danger btn-sm"
                                disabled={loading || hasVotes}
                                title={
                                  hasVotes
                                    ? "Cannot delete a candidate with votes"
                                    : "Delete candidate"
                                }
                                onClick={() =>
                                  handleDeleteCandidate(c.id, c.name)
                                }
                              >
                                Delete
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}