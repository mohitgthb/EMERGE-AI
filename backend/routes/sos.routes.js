const express = require("express");
const sosController = require("../controllers/sos.controller");
const { captureDeviceInfo } = require("../middleware/sosValidation");

const router = express.Router();

router.post("/verify", sosController.uploadMiddleware, sosController.verifySOSWithImage);
router.use(require("../middleware/auth").authenticate);
router.post("/", sosController.uploadMiddleware, captureDeviceInfo, sosController.triggerSOS);
router.use('/:sosEventId',async(req,res,next)=>{
  const event=await require('../config/db').sOSEvent.findUnique({where:{id:req.params.sosEventId}});
  if (event?.responseManaged) return res.status(409).json({message:'Review this report in the dashboard response queue'});
  next();
});
router.post("/:sosEventId/verify", sosController.verifySOSEvent);
router.post("/:sosEventId/escalate", sosController.escalateSOSEvent);
router.get("/", sosController.listSOSEvents);

module.exports = router;