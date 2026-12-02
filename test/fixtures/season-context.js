import { createSeasonContextService, SEASON_CONTEXTS } from "../../src/season/season-context.js";

// Frozen S17/S18/PBE datasets test domain behavior independently of public availability.
// Production registry/HTTP disable tests intentionally do not use this fixture.
export function createLegacySeasonFixture() {
  return createSeasonContextService({
    contexts: SEASON_CONTEXTS.map((context) => {
      if (context.id === "set17-live" || context.id === "set18-live") {
        return { ...context, status: "live", visible: true, selectable: true };
      }
      if (context.id === "set19-pbe") {
        return { ...context, status: "live", visible: true, selectable: true };
      }
      return context;
    })
  });
}
