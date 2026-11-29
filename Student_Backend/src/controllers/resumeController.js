/**
 * Student — Resume Builder Controller
 *
 * `skills` and `projects` are plain lists of text (the shape the web Resume Builder already saves).
 * Everything is cleaned and bounded here: the resume used to accept any JSON of any size.
 */
const { prisma, sendSuccess, ValidationError } = require('../../../shared');

const LIMITS = { summary: 1000, skills: 30, skill: 40, projects: 10, project: 200 };

const getMyResume = async (req, res, next) => {
  try {
    const resume = await prisma.studentResume.findUnique({
      where: { studentId: req.user.studentId },
      select: { summary: true, skills: true, projects: true, updatedAt: true },
    });
    return sendSuccess(res, resume || { summary: '', skills: [], projects: [] }, 'Resume retrieved successfully');
  } catch (err) {
    next(err);
  }
};

/** A list of short text items: trimmed, empty ones dropped, duplicates removed, bounded. */
const cleanList = (value, field, maxItems, maxLength) => {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw new ValidationError(`${field} must be a list`);
  const seen = new Set();
  const out = [];
  for (const raw of value) {
    if (typeof raw !== 'string') throw new ValidationError(`${field} must contain text only`);
    const item = raw.trim();
    if (!item) continue;
    if (item.length > maxLength) throw new ValidationError(`Each item in ${field} can be at most ${maxLength} characters`);
    const key = item.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  if (out.length > maxItems) throw new ValidationError(`You can list at most ${maxItems} in ${field}`);
  return out;
};

const updateMyResume = async (req, res, next) => {
  try {
    let { summary } = req.body;
    if (summary !== undefined) {
      if (typeof summary !== 'string') throw new ValidationError('summary must be text');
      summary = summary.trim();
      if (summary.length > LIMITS.summary) throw new ValidationError(`The summary can be at most ${LIMITS.summary} characters`);
    }
    const skills = cleanList(req.body.skills, 'skills', LIMITS.skills, LIMITS.skill);
    const projects = cleanList(req.body.projects, 'projects', LIMITS.projects, LIMITS.project);

    const resume = await prisma.studentResume.upsert({
      where: { studentId: req.user.studentId },
      create: { studentId: req.user.studentId, summary, skills, projects },
      update: { summary, skills, projects },
      select: { summary: true, skills: true, projects: true, updatedAt: true },
    });

    return sendSuccess(res, resume, 'Resume saved successfully');
  } catch (err) {
    next(err);
  }
};

module.exports = { getMyResume, updateMyResume, LIMITS };
