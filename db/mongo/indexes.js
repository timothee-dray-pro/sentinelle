// MongoDB indexes for Sentinelle (also declared in server/src/repositories/mongo.ts and created at startup).
// Manual use: mongosh "$MONGO_URL" db/mongo/indexes.js
// Retention (TTL) defaults: events 30 days, alerts 180 days (EVENT_RETENTION_DAYS / ALERT_RETENTION_DAYS).
db.events.createIndex({ timestamp: -1 });
db.events.createIndex({ ip: 1, timestamp: -1 });
db.events.createIndex({ receivedAt: 1 }, { expireAfterSeconds: 30 * 24 * 3600 });

db.alerts.createIndex({ triggeredAt: -1 });
db.alerts.createIndex({ severity: 1, triggeredAt: -1 });
db.alerts.createIndex({ ruleId: 1, triggeredAt: -1 });
db.alerts.createIndex({ ip: 1, triggeredAt: -1 });
db.alerts.createIndex({ incidentId: 1 });
db.alerts.createIndex({ createdAt: 1 }, { expireAfterSeconds: 180 * 24 * 3600 });

db.incidents.createIndex({ status: 1, lastSeen: -1 });
db.incidents.createIndex({ key: 1, lastSeen: -1 });
db.incidents.createIndex({ lastSeen: -1 });
