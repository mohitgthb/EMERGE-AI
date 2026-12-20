const multer = require("multer");
const { randomUUID } = require("node:crypto");
const { writeFile, unlink } = require("node:fs/promises");
const path = require("node:path");

const parse = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 12, fieldSize: 1024 },
}).single("emergencyImage");

function coordinate(value, max) {
  return ["string", "number"].includes(typeof value) &&
    /^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(String(value)) && Math.abs(Number(value)) <= max;
}

function extension(bytes) {
  if (bytes.subarray(0, 3).toString("hex") === "ffd8ff") return "jpg";
  if (bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a") return "png";
  if (bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return "webp";
}

async function validate(req, res, next) {
  const { latitude, longitude } = req.body || {};
  if (!coordinate(latitude, 90) || !coordinate(longitude, 180)) {
    return res.status(400).json({ message: "Valid latitude and longitude required" });
  }
  if (req.file) {
    const ext = extension(req.file.buffer);
    if (!ext) return res.status(415).json({ message: "Expected JPEG, PNG or WebP" });
    req.file.filename = "sos-" + randomUUID() + "." + ext;
    const file = path.join(__dirname, "..", "uploads", req.file.filename);
    await writeFile(file, req.file.buffer, { flag: "wx", mode: 0o600 });
    delete req.file.buffer;
    res.once("finish", () => {
      if (res.statusCode >= 400 && res.statusCode < 500) unlink(file).catch(() => {});
    });
  }
  next();
}
module.exports = [parse, validate];
