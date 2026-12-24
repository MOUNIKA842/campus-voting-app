import express from "express";
import fs from "fs/promises";
import path from "path";
import pool from "../config/db.js";
import { verifyToken, requireAdmin } from "../middleware/auth.js";
import { uploadCandidateImage } from "../middleware/upload.js";

const router = express.Router();
const uploadsDir = path.resolve(process.cwd(), "uploads");

// Safely delete an uploaded file if it lives under /uploads
async function removeUploadedFile(imageUrl) {
  if (!imageUrl || !imageUrl.includes("/uploads/")) return;
  const filename = path.basename(imageUrl.split("/uploads/").pop());
  if (!filename) return;
  try {
    await fs.unlink(path.join(uploadsDir, filename));
  } catch {
    // Ignore if file was already deleted or missing
  }
}

// Helper to get election open/closed status
async function getElectionStatus(conn = pool) {
  const [[row]] = await conn.query(
    "SELECT is_open FROM election_settings WHERE id = 1"
  );
  // Default to true if row wasn't seeded yet
  return row ? Boolean(row.is_open) : true;
}

// GET /api/candidates — returns candidates, election status, stats, and user's vote status
router.get("/candidates", verifyToken, async (req, res) => {
  try {
    const isAdmin = req.user.role === "admin";
    const electionOpen = await getElectionStatus();

    const [rows] = await pool.query(
      "SELECT id, name, party_or_role, description, image_url, vote_count FROM candidates ORDER BY id ASC"
    );

    const [[user]] = await pool.query(
      "SELECT has_voted FROM users WHERE id = ?",
      [req.user.id]
    );

    const [[statsRow]] = await pool.query(
      `SELECT
         (SELECT COUNT(*) FROM users WHERE role != 'admin') AS totalUsers,
         (SELECT COUNT(*) FROM votes) AS totalVotes`
    );

    const showCounts = isAdmin || !electionOpen;

    // Hide live vote counts from voters while the election is open
    const candidates = rows.map((c) => {
      if (showCounts) return c;
      const { vote_count, ...rest } = c;
      return rest;
    });

    res.json({
      hasVoted: Boolean(user?.has_voted),
      electionOpen,
      candidates,
      stats: showCounts
        ? {
            totalUsers: Number(statsRow?.totalUsers || 0),
            totalVotes: Number(statsRow?.totalVotes || 0),
          }
        : null,
    });
  } catch (err) {
    console.error("Error loading candidates:", err);
    res.status(500).json({ error: "Failed to load candidates." });
  }
});

// PATCH /api/election/status — Admin only: open or close voting
router.patch("/election/status", verifyToken, requireAdmin, async (req, res) => {
  const { isOpen } = req.body;

  if (typeof isOpen !== "boolean") {
    return res.status(400).json({ error: "isOpen (boolean) is required." });
  }

  try {
    await pool.query(
      `INSERT INTO election_settings (id, is_open)
       VALUES (1, ?)
       ON DUPLICATE KEY UPDATE is_open = ?`,
      [isOpen, isOpen]
    );

    res.json({
      message: isOpen
        ? "Election is now OPEN for voting."
        : "Election is now CLOSED. Final results are visible to everyone.",
      electionOpen: isOpen,
    });
  } catch (err) {
    console.error("Election status error:", err);
    res.status(500).json({ error: "Failed to update election status." });
  }
});

// POST /api/election/reset — Admin only: start a brand-new election cycle
router.post("/election/reset", verifyToken, requireAdmin, async (req, res) => {
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    await connection.query("DELETE FROM votes");
    await connection.query("UPDATE users SET has_voted = FALSE");
    await connection.query("UPDATE candidates SET vote_count = 0");
    await connection.query(
      `INSERT INTO election_settings (id, is_open)
       VALUES (1, TRUE)
       ON DUPLICATE KEY UPDATE is_open = TRUE`
    );

    await connection.commit();

    res.json({
      message:
        "New election started. All previous votes were cleared and voting is now OPEN.",
      electionOpen: true,
    });
  } catch (err) {
    await connection.rollback();
    console.error("Election reset error:", err);
    res.status(500).json({ error: "Failed to reset election." });
  } finally {
    connection.release();
  }
});

// POST /api/candidates — Admin only: add a new candidate (with optional image upload)
router.post(
  "/candidates",
  verifyToken,
  requireAdmin,
  uploadCandidateImage.single("image"),
  async (req, res) => {
    const { name, party_or_role, description } = req.body;

    if (!name || !party_or_role) {
      return res
        .status(400)
        .json({ error: "Candidate name and party/role are required." });
    }

    try {
      const cleanName = name.trim();
      const cleanRole = party_or_role.trim();
      const cleanDescription = (description || "").trim();
      const imageUrl = req.file
        ? `${req.protocol}://${req.get("host")}/uploads/${req.file.filename}`
        : null;

      const [result] = await pool.query(
        "INSERT INTO candidates (name, party_or_role, description, image_url, vote_count) VALUES (?, ?, ?, ?, 0)",
        [cleanName, cleanRole, cleanDescription, imageUrl]
      );

      res.status(201).json({
        message: "Candidate added successfully.",
        candidate: {
          id: result.insertId,
          name: cleanName,
          party_or_role: cleanRole,
          description: cleanDescription,
          image_url: imageUrl,
          vote_count: 0,
        },
      });
    } catch (err) {
      console.error("Add candidate error:", err);
      res.status(500).json({ error: "Failed to add candidate." });
    }
  }
);

// PUT /api/candidates/:id — Admin only: edit a candidate (with optional image replacement + old file cleanup)
router.put(
  "/candidates/:id",
  verifyToken,
  requireAdmin,
  uploadCandidateImage.single("image"),
  async (req, res) => {
    const { id } = req.params;
    const { name, party_or_role, description } = req.body;

    if (!name || !party_or_role) {
      return res
        .status(400)
        .json({ error: "Candidate name and party/role are required." });
    }

    try {
      const [[existing]] = await pool.query(
        "SELECT id, image_url FROM candidates WHERE id = ?",
        [id]
      );

      if (!existing) {
        return res.status(404).json({ error: "Candidate not found." });
      }

      const cleanName = name.trim();
      const cleanRole = party_or_role.trim();
      const cleanDescription = (description || "").trim();
      const imageUrl = req.file
        ? `${req.protocol}://${req.get("host")}/uploads/${req.file.filename}`
        : existing.image_url;

      await pool.query(
        "UPDATE candidates SET name = ?, party_or_role = ?, description = ?, image_url = ? WHERE id = ?",
        [cleanName, cleanRole, cleanDescription, imageUrl, id]
      );

      // Remove the previous file only after the DB update succeeds
      if (req.file && existing.image_url && existing.image_url !== imageUrl) {
        await removeUploadedFile(existing.image_url);
      }

      const [[updated]] = await pool.query(
        "SELECT id, name, party_or_role, description, image_url, vote_count FROM candidates WHERE id = ?",
        [id]
      );

      res.json({
        message: "Candidate updated successfully.",
        candidate: updated,
      });
    } catch (err) {
      console.error("Update candidate error:", err);
      res.status(500).json({ error: "Failed to update candidate." });
    }
  }
);

// DELETE /api/candidates/:id — Admin only: delete a candidate (+ clean up uploaded image)
router.delete("/candidates/:id", verifyToken, requireAdmin, async (req, res) => {
  const { id } = req.params;

  try {
    const [[existing]] = await pool.query(
      "SELECT id, image_url FROM candidates WHERE id = ?",
      [id]
    );

    if (!existing) {
      return res.status(404).json({ error: "Candidate not found." });
    }

    await pool.query("DELETE FROM candidates WHERE id = ?", [id]);
    await removeUploadedFile(existing.image_url);

    res.json({ message: "Candidate deleted successfully." });
  } catch (err) {
    if (err.code === "ER_ROW_IS_REFERENCED_2") {
      return res.status(409).json({
        error: "Cannot delete a candidate who already has votes recorded.",
      });
    }
    console.error("Delete candidate error:", err);
    res.status(500).json({ error: "Failed to delete candidate." });
  }
});

// POST /api/vote — atomic single-vote transaction
router.post("/vote", verifyToken, async (req, res) => {
  const { candidateId } = req.body;
  const userId = req.user.id;

  if (!candidateId) {
    return res.status(400).json({ error: "candidateId is required." });
  }

  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const electionOpen = await getElectionStatus(connection);
    if (!electionOpen) {
      await connection.rollback();
      return res
        .status(403)
        .json({ error: "Voting is currently closed." });
    }

    // Lock the user row to prevent concurrent double-voting
    const [[user]] = await connection.query(
      "SELECT id, has_voted FROM users WHERE id = ? FOR UPDATE",
      [userId]
    );

    if (!user) {
      await connection.rollback();
      return res.status(404).json({ error: "User not found." });
    }

    if (user.has_voted) {
      await connection.rollback();
      return res.status(409).json({ error: "You have already voted." });
    }

    const [[candidate]] = await connection.query(
      "SELECT id FROM candidates WHERE id = ?",
      [candidateId]
    );

    if (!candidate) {
      await connection.rollback();
      return res.status(404).json({ error: "Candidate not found." });
    }

    await connection.query(
      "INSERT INTO votes (user_id, candidate_id) VALUES (?, ?)",
      [userId, candidateId]
    );

    await connection.query(
      "UPDATE users SET has_voted = TRUE WHERE id = ?",
      [userId]
    );

    await connection.query(
      "UPDATE candidates SET vote_count = vote_count + 1 WHERE id = ?",
      [candidateId]
    );

    await connection.commit();

    res.status(201).json({
      message: "Vote recorded successfully.",
      hasVoted: true,
      candidateId,
    });
  } catch (err) {
    await connection.rollback();

    if (err.code === "ER_DUP_ENTRY") {
      return res.status(409).json({ error: "You have already voted." });
    }

    console.error("Vote transaction error:", err);
    res.status(500).json({ error: "Could not record vote. Please try again." });
  } finally {
    connection.release();
  }
});

export default router;