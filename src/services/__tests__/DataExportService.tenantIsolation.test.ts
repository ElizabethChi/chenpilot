jest.mock("../../config/logger", () => ({
  __esModule: true,
  default: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() },
}));

jest.mock("../../AuditLog/auditLog.service", () => ({
  auditLogService: { log: jest.fn().mockResolvedValue(undefined) },
}));

jest.mock("../../Agents/memory/memory", () => ({
  memoryStore: { get: jest.fn().mockReturnValue([]) },
}));

jest.mock("../../config/Datasource", () => {
  const users: Record<string, any> = {
    "user-a": {
      id: "user-a",
      name: "Alice",
      email: "alice@example.com",
      address: "GADDRESS_A",
      tokenType: "native",
      role: "user",
      isDeployed: true,
      isFunded: true,
      isEmailVerified: true,
      createdAt: new Date("2024-01-01T00:00:00Z"),
      updatedAt: new Date("2024-01-02T00:00:00Z"),
    },
    "user-b": {
      id: "user-b",
      name: "Bob",
      email: "bob@example.com",
      address: "GADDRESS_B",
      tokenType: "native",
      role: "user",
      isDeployed: true,
      isFunded: true,
      isEmailVerified: true,
      createdAt: new Date("2024-01-01T00:00:00Z"),
      updatedAt: new Date("2024-01-02T00:00:00Z"),
    },
  };

  return {
    __esModule: true,
    default: {
      getRepository: jest.fn((entity: { name?: string }) => {
        const name = entity?.name;
        if (name === "User") {
          return {
            findOne: jest.fn(async ({ where }: any) => users[where.id] || null),
          };
        }
        return {
          find: jest.fn(async () => []),
        };
      }),
    },
  };
});

import { DataExportService, ExportOwnershipError } from "../DataExportService";

describe("DataExportService tenant isolation", () => {
  const fixedNow = new Date("2024-06-01T00:00:00Z");

  it("rejects an export request whose requested scope does not match the authenticated principal", async () => {
    const service = new DataExportService();

    await expect(
      service.exportUserData("user-a", { userId: "user-b" }, { now: fixedNow })
    ).rejects.toThrow(ExportOwnershipError);
  });

  it("rejects an async export request for a different user's scope", async () => {
    const service = new DataExportService();

    await expect(
      service.requestAsyncExport("user-a", { userId: "user-b" }, { now: fixedNow })
    ).rejects.toThrow(ExportOwnershipError);
  });

  it("denies cross-tenant access to another user's completed export job", async () => {
    const service = new DataExportService();
    const job = await service.requestAsyncExport("user-a", undefined, { now: fixedNow });

    await expect(service.getExportJob(job.id, "user-b")).rejects.toThrow(ExportOwnershipError);
    await expect(service.getExportData(job.id, "user-b")).rejects.toThrow(ExportOwnershipError);
    await expect(service.getExportBuffer(job.id, "user-b")).rejects.toThrow(ExportOwnershipError);
  });

  it("lets the owning principal read their own export job and data", async () => {
    const service = new DataExportService();
    const job = await service.requestAsyncExport("user-a", undefined, { now: fixedNow });

    const owned = await service.getExportJob(job.id, "user-a");
    expect(owned?.userId).toBe("user-a");

    const data = await service.getExportData(job.id, "user-a");
    expect(data.profile.id).toBe("user-a");
  });

  it("returns null, not another tenant's data, for an export id that does not exist", async () => {
    const service = new DataExportService();
    await expect(service.getExportJob("does-not-exist", "user-a")).resolves.toBeNull();
  });

  it("never leaks a tenant's export job list when a different tenant's exports exist in the same process", async () => {
    const service = new DataExportService();
    const jobA = await service.requestAsyncExport("user-a", undefined, { now: fixedNow });
    const jobB = await service.requestAsyncExport("user-b", undefined, { now: fixedNow });

    service.clearUserExports("user-a");

    await expect(service.getExportJob(jobA.id, "user-a")).resolves.toBeNull();
    const stillThere = await service.getExportJob(jobB.id, "user-b");
    expect(stillThere?.userId).toBe("user-b");
  });

  it("embeds the correct userId in each tenant's exported profile, never the other tenant's", async () => {
    const service = new DataExportService();
    const exportA = await service.exportUserData("user-a", undefined, { now: fixedNow });
    const exportB = await service.exportUserData("user-b", undefined, { now: fixedNow });

    expect(exportA.profile.id).toBe("user-a");
    expect(exportA.profile.email).toBe("alice@example.com");
    expect(exportB.profile.id).toBe("user-b");
    expect(exportB.profile.email).toBe("bob@example.com");
  });
});
