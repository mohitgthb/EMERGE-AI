const jwt = require("jsonwebtoken");
const { origins, JWT_SECRET } = require("./config/runtime");
let io;

module.exports = {
    init: (httpServer) => {
        io = require("socket.io")(httpServer, {
            cors: {
                origin: origins,
                methods: ["GET", "POST", "PUT", "DELETE"],
                credentials: true,
            },
        });

        io.use((socket, next) => {
            const origin = socket.handshake.headers.origin;
            if (origin && !origins.includes(origin)) return next(new Error("Forbidden"));
            try {
                socket.data.operator = jwt.verify(socket.handshake.auth.token, JWT_SECRET);
            } catch {
                return next(new Error("Authentication required"));
            }
            next();
        });

        io.on("connection", (socket) => {
            const { vehicleId, hospitalId, exp } = socket.data.operator;
            if (vehicleId) socket.join('vehicle:' + vehicleId);
            if (hospitalId) socket.join('hospital:' + hospitalId);
            const expiry = setTimeout(() => socket.disconnect(true), exp * 1000 - Date.now());
            socket.once("disconnect", () => clearTimeout(expiry));
        });
        return io;
    },
    getIO: () => {
        if (!io) {
            throw new Error("Socket.io not initialized");
        }
        return io;
    },
};