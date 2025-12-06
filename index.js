const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
// const { MongoClient, ServerApiVersion, ObjectId } = require('mongodb');
// const busRegistry = require("./buses");
const { MongoClient, ServerApiVersion, ObjectId } = require('mongodb');

// const admin = require("firebase-admin");

// Load environment variables from .env file
dotenv.config();

// const stripe = require('stripe')(process.env.PAYMENT_GATEWAY_KEY);

const app = express();
const port = process.env.PORT || 5000;

// Middleware
app.use(cors());
app.use(express.json());

// In-memory store for demo: { busId: { lat, lng, updatedAt } }
const busLocations = {};

// Update location
// app.post("/api/update-location", (req, res) => {
//     try {
//         const { busId, lat, lng } = req.body;
//         if (!busId || typeof lat !== "number" || typeof lng !== "number") {
//             return res.status(400).json({ success: false, message: "Invalid payload" });
//         }
//         busLocations[busId] = { lat, lng, updatedAt: Date.now() };
//         return res.json({ success: true });
//     } catch (err) {
//         console.error(err);
//         return res.status(500).json({ success: false, message: "Server error" });
//     }
// });

// app.post("/api/update-location", (req, res) => {
//     try {
//         const { busId, lat, lng } = req.body;

//         if (!busId || typeof lat !== "number" || typeof lng !== "number") {
//             return res.status(400).json({ success: false, message: "Invalid payload" });
//         }

//         const meta = busRegistry[busId];

//         if (!meta) {
//             return res.status(400).json({ success: false, message: "Unknown busId" });
//         }

//         busLocations[busId] = {
//             lat,
//             lng,
//             updatedAt: Date.now(),
//             ...meta  // ADD name, number, route automatically
//         };

//         return res.json({ success: true });

//     } catch (err) {
//         console.error(err);
//         return res.status(500).json({ success: false, message: "Server error" });
//     }
// });


// Get all live locations
app.get("/api/live-locations", (req, res) => {
    res.json(busLocations);
});

// Optional: get single bus
app.get("/api/live-locations/:busId", (req, res) => {
    const { busId } = req.params;
    res.json(busLocations[busId] || null);
});



const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@cluster0.9gy3rvl.mongodb.net/?appName=Cluster0`;

// Create a MongoClient with a MongoClientOptions object to set the Stable API version
const client = new MongoClient(uri, {
    serverApi: {
        version: ServerApiVersion.v1,
        strict: true,
        deprecationErrors: true,
    }
});

async function run() {
    try {
        // Connect the client to the server	(optional starting in v4.7)
        // await client.connect();

        const userCollection = client.db("DIUTransport").collection("users");
        const busesCollection = client.db("DIUTransport").collection("buses");
        const routesCollection = client.db("DIUTransport").collection("routes");
        const noticesCollection = client.db("DIUTransport").collection("notices");
        const schedulesCollection = client.db("DIUTransport").collection("schedules");

        //user related apis
        app.get('/users', async (req, res) => {
            const result = await userCollection.find().toArray();
            res.send(result);
        });

        app.get('/users/admin/:email', async (req, res) => {
            const email = req.params.email;

            // if (email !== req.decoded.email) {
            //     return res.status(403).send({ message: 'forbidden access' })
            // }

            const query = { email: email };
            const user = await userCollection.findOne(query);
            let admin = false;
            if (user) {
                admin = user?.role === 'admin';
            }
            res.send({ admin });
        })

        app.post('/users', async (req, res) => {
            const user = req.body;
            // insert email if user doesnt exists: 
            // you can do this many ways (1. email unique, 2. upsert 3. simple checking)
            const query = { email: user.email }
            const existingUser = await userCollection.findOne(query);
            if (existingUser) {
                return res.send({ message: 'user already exists', insertedId: null })
            }
            const result = await userCollection.insertOne(user);
            res.send(result);
        });

        app.patch('/users/admin/:id', async (req, res) => {
            const id = req.params.id;
            const filter = { _id: new ObjectId(id) };
            const updatedDoc = {
                $set: {
                    role: 'admin'
                }
            }
            const result = await userCollection.updateOne(filter, updatedDoc);
            res.send(result);
        })

        app.delete('/users/:id', async (req, res) => {
            const id = req.params.id;
            const query = { _id: new ObjectId(id) }
            const result = await userCollection.deleteOne(query);
            res.send(result);
        })

        // apis for bus
        // Utility: normalize/generate busId
        function makeBusId(busName, busNumber) {
            // simple normalization: remove spaces, capitalized name-number
            const name = String(busName).trim().replace(/\s+/g, "");
            const num = String(busNumber).trim();
            return `${name}-${num}`;
        }

        app.post("/api/admin/buses", async (req, res) => {
            try {
                const { busName, busNumber, routeId = null, route = null, status = "active", extra = {} } = req.body;
                if (!busName || !busNumber) {
                    return res.status(400).json({ success: false, message: "busName and busNumber are required" });
                }

                const busId = makeBusId(busName, busNumber);
                const now = Date.now();

                const doc = {
                    busId,
                    busName,
                    busNumber: String(busNumber),
                    route,
                    routeId,
                    status,
                    lat: null,
                    lng: null,
                    updatedAt: null,
                    createdAt: now,
                    updatedMetaAt: now,
                    extra, // optional field for any additional metadata
                };

                const result = await busesCollection.insertOne(doc);
                return res.json({ success: true, data: doc, insertedId: result.insertedId });
            } catch (err) {
                console.error(err);
                if (err.code === 11000) {
                    return res.status(409).json({ success: false, message: "busId already exists" });
                }
                return res.status(500).json({ success: false, message: "Server error" });
            }
        });

        app.get("/api/admin/buses", async (req, res) => {
            try {
                const filter = {};
                if (req.query.status) filter.status = req.query.status;
                const buses = await busesCollection.find(filter).sort({ createdAt: -1 }).toArray();
                res.json({ success: true, data: buses });
            } catch (err) {
                console.error(err);
                res.status(500).json({ success: false, message: "Server error" });
            }
        });

        /* -------- Admin: Get Single Bus --------
        GET /api/admin/buses/:busId
        */
        app.get("/api/admin/buses/:busId", async (req, res) => {
            try {
                const { busId } = req.params;
                const bus = await busesCollection.findOne({ busId });
                if (!bus) return res.status(404).json({ success: false, message: "Bus not found" });
                res.json({ success: true, data: bus });
            } catch (err) {
                console.error(err);
                res.status(500).json({ success: false, message: "Server error" });
            }
        });

        /* -------- Admin: Update Bus (PUT) --------
        PUT /api/admin/buses/:busId
        body may contain: { busName, busNumber, route, status, extra }
        */
        app.put("/api/admin/buses/:busId", async (req, res) => {
            try {
                const { busId } = req.params;
                const { busName, busNumber, route, status, extra } = req.body;

                const bus = await busesCollection.findOne({ busId });
                if (!bus) return res.status(404).json({ success: false, message: "Bus not found" });

                // If busName or busNumber changed, we may want to change busId (optional workflow)
                let newBusId = busId;
                if (busName || busNumber) {
                    const newName = busName || bus.busName;
                    const newNumber = busNumber || bus.busNumber;
                    newBusId = makeBusId(newName, newNumber);
                }

                const updateDoc = {
                    $set: {
                        busId: newBusId,
                        busName: busName ?? bus.busName,
                        busNumber: (busNumber ?? bus.busNumber) ? String(busNumber ?? bus.busNumber) : bus.busNumber,
                        route: route ?? bus.route,
                        status: status ?? bus.status,
                        extra: extra ?? bus.extra,
                        updatedMetaAt: Date.now(),
                    },
                };

                // If busId changes, perform an atomic rename by inserting/updating new doc then removing old
                if (newBusId !== busId) {
                    // ensure not conflict
                    const existing = await busesCollection.findOne({ busId: newBusId });
                    if (existing) {
                        return res.status(409).json({ success: false, message: "New busId already exists" });
                    }

                    // update current doc with new fields and busId
                    await busesCollection.updateOne({ busId }, updateDoc);
                    // set busId field in doc to newBusId
                    await busesCollection.updateOne({ busId: busId }, { $set: { busId: newBusId } });
                    // To be safe, read back the new doc and return
                    const updated = await busesCollection.findOne({ busId: newBusId });
                    return res.json({ success: true, data: updated });
                } else {
                    await busesCollection.updateOne({ busId }, updateDoc);
                    const updated = await busesCollection.findOne({ busId });
                    return res.json({ success: true, data: updated });
                }
            } catch (err) {
                console.error(err);
                return res.status(500).json({ success: false, message: "Server error" });
            }
        });

        /* -------- Admin: Soft Delete Bus --------
         DELETE /api/admin/buses/:busId
         (soft delete: set status = 'deleted' or inactive)
        */
        app.delete("/api/admin/buses/:busId", async (req, res) => {
            try {
                const { busId } = req.params;
                const result = await busesCollection.updateOne(
                    { busId },
                    { $set: { status: "deleted", updatedMetaAt: Date.now() } }
                );
                if (result.matchedCount === 0) return res.status(404).json({ success: false, message: "Bus not found" });
                res.json({ success: true, message: "Bus soft-deleted" });
            } catch (err) {
                console.error(err);
                res.status(500).json({ success: false, message: "Server error" });
            }
        });


        /* -------- Driver: Update Live Location (Upsert) --------
 POST /api/live-location
 body: { busId, lat, lng }
*/
        app.post("/api/live-location", async (req, res) => {
            try {
                const { busId, lat, lng } = req.body;
                if (!busId || typeof lat !== "number" || typeof lng !== "number") {
                    return res.status(400).json({ success: false, message: "Invalid payload (busId, lat:number, lng:number required)" });
                }

                // Ensure bus exists in registry
                const bus = await busesCollection.findOne({ busId });
                if (!bus) {
                    // Option A: reject unknown bus
                    return res.status(404).json({ success: false, message: "Bus not found in registry. Add it from admin first." });
                    // Option B (alternative): upsert a minimal registry record (uncomment if you prefer)
                    // await busesCollection.updateOne(
                    //   { busId },
                    //   { $setOnInsert: { busId, busName: busId.split('-')[0], busNumber: busId.split('-')[1], route: null, status: "active", createdAt: Date.now() } },
                    //   { upsert: true }
                    // );
                }

                // Update only location fields
                const now = Date.now();
                await busesCollection.updateOne(
                    { busId },
                    {
                        $set: {
                            lat,
                            lng,
                            updatedAt: now,
                            status: bus.status || "active",
                        },
                    }
                );

                return res.json({ success: true });
            } catch (err) {
                console.error(err);
                return res.status(500).json({ success: false, message: "Server error" });
            }
        });

        /* -------- Public: Get All Live Locations --------
         GET /api/live-locations
         returns object keyed by busId for easy client mapping
        */
        app.get("/api/live-locations", async (req, res) => {
            try {
                // only return active or non-deleted buses
                const docs = await busesCollection.find({ status: { $ne: "deleted" } }).toArray();

                // convert to { busId: {lat, lng, route, busName, busNumber, updatedAt} }
                const out = {};
                for (const d of docs) {
                    out[d.busId] = {
                        lat: d.lat,
                        lng: d.lng,
                        route: d.route,
                        busName: d.busName,
                        busNumber: d.busNumber,
                        updatedAt: d.updatedAt,
                        status: d.status,
                    };
                }
                res.json(out);
            } catch (err) {
                console.error(err);
                res.status(500).json({ success: false, message: "Server error" });
            }
        });

        /* -------- Public: Get Single Bus Live --------
         GET /api/live-locations/:busId
        */
        app.get("/api/live-locations/:busId", async (req, res) => {
            try {
                const { busId } = req.params;
                const d = await busesCollection.findOne({ busId });
                if (!d) return res.status(404).json({ success: false, message: "Bus not found" });

                return res.json({
                    busId: d.busId,
                    lat: d.lat,
                    lng: d.lng,
                    route: d.route,
                    busName: d.busName,
                    busNumber: d.busNumber,
                    updatedAt: d.updatedAt,
                    status: d.status,
                });
            } catch (err) {
                console.error(err);
                res.status(500).json({ success: false, message: "Server error" });
            }
        });

        //routes apis
        app.post("/api/admin/routes", async (req, res) => {
            try {
                const { routeId, title, start, end, stops = [] } = req.body;

                if (!routeId || !title) {
                    return res.status(400).json({ success: false, message: "routeId and title are required" });
                }

                const now = Date.now();

                const doc = {
                    routeId,
                    title,
                    start,
                    end,
                    stops,
                    status: "active",
                    createdAt: now,
                    updatedAt: now
                };

                await routesCollection.insertOne(doc);

                return res.json({ success: true, data: doc });

            } catch (err) {
                console.error(err);
                if (err.code === 11000)
                    return res.status(409).json({ success: false, message: "Route already exists" });

                return res.status(500).json({ success: false, message: "Server error" });
            }
        });

        app.get("/api/admin/routes", async (req, res) => {
            try {
                const result = await routesCollection.find({}).toArray();
                res.json({ success: true, data: result });
            } catch (err) {
                console.error(err);
                res.status(500).json({ success: false, message: "Server error" });
            }
        });

        app.put("/api/admin/routes/:routeId", async (req, res) => {
            try {
                const { routeId } = req.params;
                const updates = req.body;

                updates.updatedAt = Date.now();

                await routesCollection.updateOne({ routeId }, { $set: updates });

                const updated = await routesCollection.findOne({ routeId });

                res.json({ success: true, data: updated });

            } catch (err) {
                console.error(err);
                res.status(500).json({ success: false, message: "Server error" });
            }
        });

        app.delete("/api/admin/routes/:routeId", async (req, res) => {
            try {
                await routesCollection.updateOne(
                    { routeId: req.params.routeId },
                    { $set: { status: "deleted", updatedAt: Date.now() } }
                );

                res.json({ success: true, message: "Route deleted" });
            } catch (err) {
                res.status(500).json({ success: false, message: "Server error" });
            }
        });

        // -------- Admin: Create Schedule --------
        // POST /api/admin/schedules
        app.post("/api/admin/schedules", async (req, res) => {
            try {
                const {
                    routeNo,
                    routeName,
                    startTime = [],
                    departureTime = [],
                    details = "",
                    coordinates = []
                } = req.body;

                if (!routeNo || !routeName) {
                    return res.status(400).json({ success: false, message: "routeNo and routeName are required" });
                }

                const now = Date.now();
                const doc = {
                    routeNo,
                    routeName,
                    startTime,
                    departureTime,
                    details,
                    coordinates,
                    status: "active",
                    createdAt: now,
                    updatedAt: now
                };

                const result = await schedulesCollection.insertOne(doc);
                res.json({ success: true, data: doc, insertedId: result.insertedId });
            } catch (err) {
                console.error(err);
                res.status(500).json({ success: false, message: "Server error" });
            }
        });

        // -------- Public: Get All Schedules --------
        // GET /api/schedules
        app.get("/api/schedules", async (req, res) => {
            try {
                const schedules = await schedulesCollection
                    .find({ status: { $ne: "deleted" } })
                    .sort({ createdAt: -1 })
                    .toArray();
                res.json({ success: true, data: schedules });
            } catch (err) {
                console.error(err);
                res.status(500).json({ success: false, message: "Server error" });
            }
        });

        //assign route
        app.put("/api/admin/buses/:busId/assign-route", async (req, res) => {
            try {
                const { busId } = req.params;
                const { routeId } = req.body;

                const route = await routesCollection.findOne({ routeId });
                if (!route)
                    return res.status(404).json({ success: false, message: "Route not found" });

                await busesCollection.updateOne(
                    { busId },
                    {
                        $set: {
                            routeId,
                            route: route.title || routeId,
                            updatedMetaAt: Date.now()
                        }
                    }
                );

                const updated = await busesCollection.findOne({ busId });

                res.json({ success: true, data: updated });

            } catch (err) {
                console.error(err);
                res.status(500).json({ success: false, message: "Server error" });
            }
        });

        // -------- Admin: Assign Bus to Schedule Time Slot --------
        // PUT /api/admin/buses/:busId/assign-schedule
        app.put("/api/admin/buses/:busId/assign-schedule", async (req, res) => {
            try {
                const { busId } = req.params;
                const { scheduleId, timeSlot, direction } = req.body; // direction: "toDSC" or "fromDSC"

                if (!scheduleId || !timeSlot || !direction) {
                    return res.status(400).json({ 
                        success: false, 
                        message: "scheduleId, timeSlot, and direction are required" 
                    });
                }

                const schedule = await schedulesCollection.findOne({ _id: new ObjectId(scheduleId) });
                if (!schedule) {
                    return res.status(404).json({ success: false, message: "Schedule not found" });
                }

                // Validate time slot exists in schedule
                const validTimes = direction === "toDSC" ? schedule.startTime : schedule.departureTime;
                if (!validTimes.includes(timeSlot)) {
                    return res.status(400).json({ 
                        success: false, 
                        message: `Time slot ${timeSlot} not found in schedule ${direction}` 
                    });
                }

                const bus = await busesCollection.findOne({ busId });
                if (!bus) {
                    return res.status(404).json({ success: false, message: "Bus not found" });
                }

                // Initialize assignments array if it doesn't exist
                const assignments = bus.assignments || [];
                
                // Check if assignment already exists
                const existingIndex = assignments.findIndex(
                    a => a.scheduleId === scheduleId && a.timeSlot === timeSlot && a.direction === direction
                );

                const assignment = {
                    scheduleId,
                    scheduleRouteNo: schedule.routeNo,
                    scheduleRouteName: schedule.routeName,
                    timeSlot,
                    direction,
                    assignedAt: Date.now()
                };

                if (existingIndex >= 0) {
                    // Update existing assignment
                    assignments[existingIndex] = assignment;
                } else {
                    // Add new assignment
                    assignments.push(assignment);
                }

                await busesCollection.updateOne(
                    { busId },
                    {
                        $set: {
                            assignments,
                            updatedMetaAt: Date.now()
                        }
                    }
                );

                const updated = await busesCollection.findOne({ busId });
                res.json({ success: true, data: updated });

            } catch (err) {
                console.error(err);
                res.status(500).json({ success: false, message: "Server error" });
            }
        });

        // -------- Admin: Remove Bus Schedule Assignment --------
        // DELETE /api/admin/buses/:busId/assignments/:assignmentIndex
        app.delete("/api/admin/buses/:busId/assignments/:assignmentIndex", async (req, res) => {
            try {
                const { busId, assignmentIndex } = req.params;
                const index = parseInt(assignmentIndex);

                const bus = await busesCollection.findOne({ busId });
                if (!bus) {
                    return res.status(404).json({ success: false, message: "Bus not found" });
                }

                const assignments = bus.assignments || [];
                if (index < 0 || index >= assignments.length) {
                    return res.status(400).json({ success: false, message: "Invalid assignment index" });
                }

                assignments.splice(index, 1);

                await busesCollection.updateOne(
                    { busId },
                    {
                        $set: {
                            assignments,
                            updatedMetaAt: Date.now()
                        }
                    }
                );

                const updated = await busesCollection.findOne({ busId });
                res.json({ success: true, data: updated });

            } catch (err) {
                console.error(err);
                res.status(500).json({ success: false, message: "Server error" });
            }
        });

        // -------- Public: Get Live Schedules with Assigned Buses --------
        // GET /api/live-schedules
        // app.get("/api/live-schedules", async (req, res) => {
        //     try {
        //         const now = new Date();
        //         const currentHour = now.getHours();
        //         const currentMinute = now.getMinutes();
                
        //         // Get all active schedules
        //         const schedules = await schedulesCollection
        //             .find({ status: { $ne: "deleted" } })
        //             .toArray();

        //         // Get all buses with assignments
        //         const buses = await busesCollection
        //             .find({ status: { $ne: "deleted" } })
        //             .toArray();

        //         // Helper function to parse time string (e.g., "08:00 AM") to minutes
        //         const parseTime = (timeStr) => {
        //             const match = timeStr.match(/(\d+):(\d+)\s*(AM|PM)/i);
        //             if (!match) return null;
        //             let hours = parseInt(match[1]);
        //             const minutes = parseInt(match[2]);
        //             const period = match[3].toUpperCase();
                    
        //             if (period === "PM" && hours !== 12) hours += 12;
        //             if (period === "AM" && hours === 12) hours = 0;
                    
        //             return hours * 60 + minutes;
        //         };

        //         // Helper function to check if time is upcoming (within next 3 hours)
        //         const isUpcoming = (timeStr) => {
        //             const timeMinutes = parseTime(timeStr);
        //             if (timeMinutes === null) return false;
        //             const currentMinutes = currentHour * 60 + currentMinute;
        //             const diff = timeMinutes - currentMinutes;
        //             return diff >= 0 && diff <= 180; // Next 3 hours
        //         };

        //         // Process schedules and attach assigned buses
        //         const liveSchedules = schedules.map(schedule => {
        //             const scheduleObj = {
        //                 ...schedule,
        //                 toDSC: [],
        //                 fromDSC: []
        //             };

        //             const scheduleIdStr = schedule._id.toString();

        //             // Process startTime (to DSC)
        //             schedule.startTime.forEach(timeSlot => {
        //                 if (isUpcoming(timeSlot)) {
        //                     const assignedBuses = buses
        //                         .filter(bus => 
        //                             bus.assignments?.some(a => {
        //                                 const aScheduleId = String(a.scheduleId || '');
        //                                 return aScheduleId === scheduleIdStr &&
        //                                     a.timeSlot === timeSlot &&
        //                                     a.direction === "toDSC";
        //                             })
        //                         )
        //                         .map(bus => ({
        //                             busId: bus.busId,
        //                             busName: bus.busName,
        //                             busNumber: bus.busNumber
        //                         }));

        //                     scheduleObj.toDSC.push({
        //                         time: timeSlot,
        //                         buses: assignedBuses
        //                     });
        //                 }
        //             });

        //             // Process departureTime (from DSC)
        //             schedule.departureTime.forEach(timeSlot => {
        //                 if (isUpcoming(timeSlot)) {
        //                     const assignedBuses = buses
        //                         .filter(bus => 
        //                             bus.assignments?.some(a => {
        //                                 const aScheduleId = String(a.scheduleId || '');
        //                                 return aScheduleId === scheduleIdStr &&
        //                                     a.timeSlot === timeSlot &&
        //                                     a.direction === "fromDSC";
        //                             })
        //                         )
        //                         .map(bus => ({
        //                             busId: bus.busId,
        //                             busName: bus.busName,
        //                             busNumber: bus.busNumber
        //                         }));

        //                     scheduleObj.fromDSC.push({
        //                         time: timeSlot,
        //                         buses: assignedBuses
        //                     });
        //                 }
        //             });

        //             return scheduleObj;
        //         }).filter(schedule => 
        //             schedule.toDSC.length > 0 || schedule.fromDSC.length > 0
        //         );

        //         // Sort by earliest time
        //         liveSchedules.sort((a, b) => {
        //             const aTimes = [...a.toDSC.map(t => t.time), ...a.fromDSC.map(t => t.time)];
        //             const bTimes = [...b.toDSC.map(t => t.time), ...b.fromDSC.map(t => t.time)];
        //             if (aTimes.length === 0) return 1;
        //             if (bTimes.length === 0) return -1;
        //             const aMin = Math.min(...aTimes.map(parseTime).filter(t => t !== null));
        //             const bMin = Math.min(...bTimes.map(parseTime).filter(t => t !== null));
        //             return aMin - bMin;
        //         });

        //         res.json({ success: true, data: liveSchedules });

        //     } catch (err) {
        //         console.error(err);
        //         res.status(500).json({ success: false, message: "Server error" });
        //     }
        // });


        app.get("/api/live-schedules", async (req, res) => {
            try {
                // Get all schedules & buses
                const schedules = await schedulesCollection
                    .find({ status: { $ne: "deleted" } })
                    .toArray();
        
                const buses = await busesCollection
                    .find({ status: { $ne: "deleted" } })
                    .toArray();
        
                // Process schedules and attach only assigned buses
                const liveSchedules = schedules.map(schedule => {
                    const scheduleObj = {
                        ...schedule,
                        toDSC: [],
                        fromDSC: []
                    };
        
                    const scheduleIdStr = schedule._id.toString();
        
                    // ---- TO DSC (start times) ----
                    schedule.startTime.forEach(timeSlot => {
                        const assignedBuses = buses
                            .filter(bus =>
                                bus.assignments?.some(a => {
                                    const aScheduleId = String(a.scheduleId || "");
                                    return (
                                        aScheduleId === scheduleIdStr &&
                                        a.timeSlot === timeSlot &&
                                        a.direction === "toDSC"
                                    );
                                })
                            )
                            .map(bus => ({
                                busId: bus.busId,
                                busName: bus.busName,
                                busNumber: bus.busNumber
                            }));
        
                        if (assignedBuses.length > 0) {
                            scheduleObj.toDSC.push({
                                time: timeSlot,
                                buses: assignedBuses
                            });
                        }
                    });
        
                    // ---- FROM DSC (departure times) ----
                    schedule.departureTime.forEach(timeSlot => {
                        const assignedBuses = buses
                            .filter(bus =>
                                bus.assignments?.some(a => {
                                    const aScheduleId = String(a.scheduleId || "");
                                    return (
                                        aScheduleId === scheduleIdStr &&
                                        a.timeSlot === timeSlot &&
                                        a.direction === "fromDSC"
                                    );
                                })
                            )
                            .map(bus => ({
                                busId: bus.busId,
                                busName: bus.busName,
                                busNumber: bus.busNumber
                            }));
        
                        if (assignedBuses.length > 0) {
                            scheduleObj.fromDSC.push({
                                time: timeSlot,
                                buses: assignedBuses
                            });
                        }
                    });
        
                    return scheduleObj;
                })
                // Only return schedules that have at least 1 assigned bus
                .filter(schedule =>
                    schedule.toDSC.length > 0 || schedule.fromDSC.length > 0
                );
        
                res.json({ success: true, data: liveSchedules });
        
            } catch (err) {
                console.error(err);
                res.status(500).json({ success: false, message: "Server error" });
            }
        });

        
        
        // GET all notices
        app.get("/api/notices", async (req, res) => {
            const notices = await noticesCollection.find().sort({ date: -1 }).toArray();
            res.send(notices);
        });

        app.post("/notices", async (req, res) => {
            try {
                const notice = req.body;
                const result = await noticesCollection.insertOne(notice);
                res.send(result);
            } catch (error) {
                console.error("ERROR INSERTING NOTICE:", error);  
                res.status(500).send({ message: "Server Error" });
            }
        });





        // Send a ping to confirm a successful connection
        await client.db("admin").command({ ping: 1 });
        console.log("Pinged your deployment. You successfully connected to MongoDB!");
    } finally {
        // Ensures that the client will close when you finish/error
        // await client.close();
    }
}
run().catch(console.dir);


// Sample route
app.get('/', (req, res) => {
    res.send('DIU Transport Server is running');
});

// Start the server
app.listen(port, () => {
    console.log(`Server is listening on port ${port}`);
});
