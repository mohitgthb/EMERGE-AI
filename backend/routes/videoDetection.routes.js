const express = require("express");
const multer = require("multer");
const { processVideo } = require("../controllers/videoDetection.controller");

const router = express.Router();
const upload = multer({ dest: "uploads/", limits: { fileSize: 30 * 1024 * 1024, files: 1 } });

router.post("/process-video", upload.single("file"), processVideo);

module.exports = router;
