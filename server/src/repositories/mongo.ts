import mongoose, { Schema, type Connection, type Model } from "mongoose";
import { incidentStatuses, type Alert, type Incident, type IncidentStatus } from "../domain/alert.js";
import { severities, type Severity } from "../domain/rule.js";
import { emptySeverityCounts } from "./stats.js";
import type {
  AlertQuery,
  AlertRepository,
  AlertStats,
  EventRepository,
  IncidentQuery,
  IncidentRepository,
  Page,
  StoredEvent,
} from "./types.js";

type WithMongoId<T extends { id: string }> = Omit<T, "id"> & { _id: string };

const toDoc = <T extends { id: string }>(value: T): WithMongoId<T> => {
  const { id, ...rest } = value;
  return { _id: id, ...rest };
};
const fromDoc = <T extends { id: string }>(doc: WithMongoId<T>): T => {
  const { _id, ...rest } = doc;
  return { id: _id, ...rest } as unknown as T;
};

export interface RetentionOptions {
  eventRetentionDays: number;
  alertRetentionDays: number;
}

function buildModels(connection: Connection, retention: RetentionOptions) {
  const eventSchema = new Schema<WithMongoId<StoredEvent>>(
    {
      _id: String,
      timestamp: { type: Date, required: true },
      source: { type: String, required: true },
      host: String,
      ip: String,
      user: String,
      action: String,
      status: String,
      path: String,
      raw: String,
      meta: Schema.Types.Mixed,
      receivedAt: { type: Date, required: true },
      agentKeyId: String,
    },
    { versionKey: false, collection: "events" },
  );
  eventSchema.index({ timestamp: -1 });
  eventSchema.index({ ip: 1, timestamp: -1 });
  eventSchema.index({ receivedAt: 1 }, { expireAfterSeconds: retention.eventRetentionDays * 86_400 });

  const alertSchema = new Schema<WithMongoId<Alert>>(
    {
      _id: String,
      ruleId: String,
      ruleTitle: String,
      severity: { type: String, enum: severities },
      technique: String,
      groupBy: String,
      groupKey: String,
      ip: String,
      user: String,
      host: String,
      eventIds: [String],
      occurrences: Number,
      firstSeen: Date,
      lastSeen: Date,
      triggeredAt: Date,
      score: Number,
      scoreBreakdown: { severity: Number, occurrences: Number, reputation: Number, total: Number },
      incidentId: String,
      createdAt: Date,
      updatedAt: Date,
    },
    { versionKey: false, collection: "alerts" },
  );
  alertSchema.index({ triggeredAt: -1 });
  alertSchema.index({ severity: 1, triggeredAt: -1 });
  alertSchema.index({ ruleId: 1, triggeredAt: -1 });
  alertSchema.index({ ip: 1, triggeredAt: -1 });
  alertSchema.index({ incidentId: 1 });
  alertSchema.index({ createdAt: 1 }, { expireAfterSeconds: retention.alertRetentionDays * 86_400 });

  const incidentSchema = new Schema<WithMongoId<Incident>>(
    {
      _id: String,
      key: String,
      title: String,
      status: { type: String, enum: incidentStatuses },
      severity: { type: String, enum: severities },
      score: Number,
      critical: Boolean,
      alertIds: [String],
      ruleIds: [String],
      techniques: [String],
      alertCount: Number,
      firstSeen: Date,
      lastSeen: Date,
      createdAt: Date,
      updatedAt: Date,
    },
    { versionKey: false, collection: "incidents" },
  );
  incidentSchema.index({ status: 1, lastSeen: -1 });
  incidentSchema.index({ key: 1, lastSeen: -1 });
  incidentSchema.index({ lastSeen: -1 });

  return {
    Event: connection.model("Event", eventSchema),
    Alert: connection.model("Alert", alertSchema),
    Incident: connection.model("Incident", incidentSchema),
  };
}

function duplicateIndexes(error: unknown): Set<number> | null {
  const candidate = error as { code?: number; writeErrors?: unknown };
  if (!candidate.writeErrors && candidate.code !== 11000) return null;
  const list = Array.isArray(candidate.writeErrors) ? candidate.writeErrors : candidate.writeErrors ? [candidate.writeErrors] : [];
  const errors = list as { index: number; code: number }[];
  if (errors.some((e) => e.code !== 11000)) return null;
  return new Set(errors.map((e) => e.index));
}

export class MongoEventRepository implements EventRepository {
  constructor(private readonly model: Model<WithMongoId<StoredEvent>>) {}

  async insertMany(events: StoredEvent[]): Promise<string[]> {
    if (events.length === 0) return [];
    const ids = events.map((e) => e.id);
    const existing = new Set((await this.model.find({ _id: { $in: ids } }, { _id: 1 }).lean()).map((d) => d._id));
    const fresh = events.filter((e) => !existing.has(e.id)).map(toDoc);
    if (fresh.length === 0) return [];
    try {
      await this.model.collection.insertMany(fresh as never[], { ordered: false });
      return fresh.map((d) => d._id);
    } catch (error) {
      const failed = duplicateIndexes(error);
      if (!failed) throw error;
      return fresh.filter((_, index) => !failed.has(index)).map((d) => d._id);
    }
  }

  async findByIds(ids: string[]): Promise<StoredEvent[]> {
    const docs = await this.model.find({ _id: { $in: ids } }).sort({ timestamp: 1, _id: 1 }).lean();
    return docs.map((doc) => fromDoc<StoredEvent>(doc));
  }

  countSince(since: Date): Promise<number> {
    return this.model.countDocuments({ receivedAt: { $gte: since } }).exec();
  }

  async perMinute(since: Date): Promise<{ minute: string; count: number }[]> {
    const rows = await this.model.aggregate<{ _id: Date; count: number }>([
      { $match: { timestamp: { $gte: since } } },
      { $group: { _id: { $dateTrunc: { date: "$timestamp", unit: "minute" } }, count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]);
    return rows.map((row) => ({ minute: row._id.toISOString(), count: row.count }));
  }
}

export class MongoAlertRepository implements AlertRepository {
  constructor(private readonly model: Model<WithMongoId<Alert>>) {}

  async upsert(alert: Alert): Promise<void> {
    await this.model.replaceOne({ _id: alert.id }, toDoc(alert), { upsert: true });
  }

  async findById(id: string): Promise<Alert | null> {
    const doc = await this.model.findById(id).lean();
    return doc ? fromDoc<Alert>(doc) : null;
  }

  async list(query: AlertQuery): Promise<Page<Alert>> {
    const filter: Record<string, unknown> = {};
    if (query.severity) filter.severity = { $in: query.severity };
    if (query.ruleId) filter.ruleId = query.ruleId;
    if (query.ip) filter.ip = query.ip;
    if (query.incidentId) filter.incidentId = query.incidentId;
    if (query.from || query.to) {
      filter.triggeredAt = { ...(query.from ? { $gte: query.from } : {}), ...(query.to ? { $lte: query.to } : {}) };
    }
    const [docs, total] = await Promise.all([
      this.model
        .find(filter)
        .sort({ triggeredAt: -1 })
        .skip((query.page - 1) * query.limit)
        .limit(query.limit)
        .lean(),
      this.model.countDocuments(filter),
    ]);
    return { items: docs.map((doc) => fromDoc<Alert>(doc)), total };
  }

  async stats(since: Date): Promise<AlertStats> {
    const [facets] = await this.model.aggregate<{
      severity: { _id: Severity; count: number }[];
      technique: { _id: string; count: number }[];
      hour: { _id: Date; count: number }[];
    }>([
      { $match: { triggeredAt: { $gte: since } } },
      {
        $facet: {
          severity: [{ $group: { _id: "$severity", count: { $sum: 1 } } }],
          technique: [{ $group: { _id: "$technique", count: { $sum: 1 } } }, { $sort: { count: -1 } }],
          hour: [{ $group: { _id: { $dateTrunc: { date: "$triggeredAt", unit: "hour" } }, count: { $sum: 1 } } }, { $sort: { _id: 1 } }],
        },
      },
    ]);
    const bySeverity = emptySeverityCounts();
    for (const row of facets?.severity ?? []) bySeverity[row._id] = row.count;
    return {
      total: Object.values(bySeverity).reduce((sum, n) => sum + n, 0),
      bySeverity,
      byTechnique: (facets?.technique ?? []).map((row) => ({ technique: row._id, count: row.count })),
      byHour: (facets?.hour ?? []).map((row) => ({ hour: row._id.toISOString(), count: row.count })),
    };
  }
}

export class MongoIncidentRepository implements IncidentRepository {
  constructor(private readonly model: Model<WithMongoId<Incident>>) {}

  async upsert(incident: Incident): Promise<void> {
    await this.model.replaceOne({ _id: incident.id }, toDoc(incident), { upsert: true });
  }

  async findById(id: string): Promise<Incident | null> {
    const doc = await this.model.findById(id).lean();
    return doc ? fromDoc<Incident>(doc) : null;
  }

  async list(query: IncidentQuery): Promise<Page<Incident>> {
    const filter: Record<string, unknown> = {};
    if (query.status) filter.status = { $in: query.status };
    if (query.severity) filter.severity = { $in: query.severity };
    if (query.ip) filter.key = query.ip;
    const [docs, total] = await Promise.all([
      this.model
        .find(filter)
        .sort({ lastSeen: -1 })
        .skip((query.page - 1) * query.limit)
        .limit(query.limit)
        .lean(),
      this.model.countDocuments(filter),
    ]);
    return { items: docs.map((doc) => fromDoc<Incident>(doc)), total };
  }

  async listActive(since: Date): Promise<Incident[]> {
    const docs = await this.model.find({ status: { $in: ["open", "in_progress"] }, lastSeen: { $gte: since } }).lean();
    return docs.map((doc) => fromDoc<Incident>(doc));
  }

  async countByStatus(): Promise<Record<IncidentStatus, number>> {
    const rows = await this.model.aggregate<{ _id: IncidentStatus; count: number }>([{ $group: { _id: "$status", count: { $sum: 1 } } }]);
    const counts = Object.fromEntries(incidentStatuses.map((s) => [s, 0])) as Record<IncidentStatus, number>;
    for (const row of rows) counts[row._id] = row.count;
    return counts;
  }

  countCritical(): Promise<number> {
    return this.model.countDocuments({ critical: true, status: { $in: ["open", "in_progress"] } }).exec();
  }
}

export async function connectMongo(url: string, retention: RetentionOptions) {
  const connection = await mongoose.createConnection(url, { serverSelectionTimeoutMS: 10_000 }).asPromise();
  const models = buildModels(connection, retention);
  await Promise.all([models.Event.syncIndexes(), models.Alert.syncIndexes(), models.Incident.syncIndexes()]);
  return {
    connection,
    events: new MongoEventRepository(models.Event),
    alerts: new MongoAlertRepository(models.Alert),
    incidents: new MongoIncidentRepository(models.Incident),
    ping: async () => {
      await connection.db?.admin().ping();
    },
  };
}
