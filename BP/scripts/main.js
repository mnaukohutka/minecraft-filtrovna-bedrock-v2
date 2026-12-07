import {
  world,
  system,
  ItemStack,
  ItemTypes,
  EquipmentSlot,
} from "@minecraft/server";

const FILTER_ID = "filtrovna:filtr";
const INSIDE_ID = "filtrovna:golem_inside";
const MINI_ID = "filtrovna:mini_copper_golem";
const DIMENSIONS = ["minecraft:overworld", "minecraft:nether", "minecraft:the_end"];

const FILTER_INSPECT_TICKS = 36;
const FILTER_OUTPUT_TICKS = 24;
const FILTER_STUCK_TICKS = 24;

const OXIDATION = ["unoxidized", "exposed", "weathered", "oxidized"];
const OXIDATION_FACTOR = {
  unoxidized: 1,
  exposed: 0.85,
  weathered: 0.7225,
  oxidized: 0.614125,
};
const BASE_SPEED = 0.3;
const MAX_CARRY = 10;
const OXIDATION_INTERVAL_MS = 300000;
const OXIDATION_CHANCE = 0.25;

const spawnCooldown = new Map();
const spawnGrace = new Map();
const filterNext = new Map();
const filterStatus = new Map();
const golemCache = new Map();
const golemCheckAt = new Map();
const lastDupCheck = new Map();
let worldReady = false;
const filterPending = new Map();
const filterCooldowns = new Map();
const filterKeys = new Set();
const FILTER_KEYS_PROPERTY = "filtrovna:filter_keys";

function filterKey(block) {
  return `${block.dimension.id}|${block.x},${block.y},${block.z}`;
}

function parseFilterKey(key) {
  if (typeof key !== "string") return undefined;
  const [dimensionId, coords] = key.split("|");
  const [x, y, z] = (coords ?? "").split(",").map(Number);
  if (!dimensionId || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
    return undefined;
  }
  return { dimensionId, x, y, z };
}

function resetFilterRuntime(key) {
  filterNext.delete(key);
  filterStatus.delete(key);
  golemCache.delete(key);
  golemCheckAt.delete(key);
  lastDupCheck.delete(key);
  idleSoundAt.delete(key);
}

function forgetFilter(key) {
  filterKeys.delete(key);
  filterPending.delete(key);
  filterCooldowns.delete(key);
  spawnGrace.delete(key);
  spawnCooldown.delete(key);
  resetFilterRuntime(key);
}

function getFilterBlock(parsed) {
  try {
    const dimension = world.getDimension(parsed.dimensionId);
    const block = dimension.getBlock({ x: parsed.x, y: parsed.y, z: parsed.z });
    return { dimension, block };
  } catch {
    return undefined;
  }
}

function loadFilterKeys() {
  filterKeys.clear();
  let raw;
  try {
    raw = world.getDynamicProperty(FILTER_KEYS_PROPERTY);
  } catch {
    return;
  }
  if (typeof raw !== "string") return;
  try {
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return;
    for (const key of list) {
      if (typeof key === "string") filterKeys.add(key);
    }
  } catch {}
}

function saveFilterKeys() {
  try {
    world.setDynamicProperty(FILTER_KEYS_PROPERTY, JSON.stringify([...filterKeys]));
  } catch {}
}

function logErr(where, err) {
  try {
    console.warn(`[Filtrovna] ${where}: ${err?.message ?? err}`);
  } catch {}
}

function safeGetEntities(dimension, options) {
  try {
    return dimension.getEntities(options);
  } catch {
    return [];
  }
}

function safeRemove(entity) {
  try {
    entity.remove();
  } catch {}
}

function getBlockDynamic(block, key) {
  try {
    return block.getComponent("minecraft:dynamic_properties")?.get(key);
  } catch {
    return undefined;
  }
}

function setBlockDynamic(block, key, value) {
  try {
    block.getComponent("minecraft:dynamic_properties")?.set(key, value);
  } catch {}
}

function getContainer(entity) {
  if (!entity || !entity.isValid) return undefined;
  try {
    return entity.getComponent("minecraft:inventory")?.container;
  } catch {
    return undefined;
  }
}

function countItems(container) {
  let total = 0;
  for (let i = 0; i < container.size; i++) {
    const item = container.getItem(i);
    if (item) total += item.amount;
  }
  return total;
}

function firstItem(container) {
  if (!container) return undefined;
  for (let i = 0; i < container.size; i++) {
    const item = container.getItem(i);
    if (item) return item;
  }
  return undefined;
}

const lastHeld = new Map();

function setHeldItem(entity, item) {
  if (!entity || !entity.isValid) return;
  const next = item ? item.typeId : undefined;
  if (lastHeld.get(entity.id) === next) return;
  lastHeld.set(entity.id, next);
  try {
    if (!item) {
      entity.runCommand("replaceitem entity @s slot.weapon.mainhand 0 air 1");
    } else {
      entity.runCommand(
        `replaceitem entity @s slot.weapon.mainhand 0 ${item.typeId} 1`,
      );
    }
  } catch {}
  try {
    const equippable = entity.getComponent("minecraft:equippable");
    if (!equippable) return;
    if (!item) {
      equippable.setEquipment(EquipmentSlot.Mainhand, undefined);
      return;
    }
    const held = item.clone();
    held.amount = 1;
    equippable.setEquipment(EquipmentSlot.Mainhand, held);
  } catch {}
}

function countItemsIn(container, section) {
  let total = 0;
  for (let i = section.start; i <= section.end; i++) {
    const item = container.getItem(i);
    if (item) total += item.amount;
  }
  return total;
}


function firstNonEmpty(container, start, end) {
  for (let i = start; i <= end; i++) {
    if (container.getItem(i)) return i;
  }
  return -1;
}

function makeStack(itemType, amount) {
  const stack = new ItemStack(itemType, 1);
  const maximum = Math.max(1, stack.maxAmount || 64);
  stack.amount = Math.max(1, Math.min(amount, maximum));
  return stack;
}

function insertIntoSection(container, start, end, stack) {
  if (!stack || stack.amount <= 0) return 0;
  let remaining = stack.amount;
  const max = stack.maxAmount ?? 64;

  for (let i = start; i <= end && remaining > 0; i++) {
    const existing = container.getItem(i);
    if (!existing || existing.typeId !== stack.typeId) continue;
    const room = max - existing.amount;
    if (room <= 0) continue;
    const move = Math.min(room, remaining);
    existing.amount += move;
    container.setItem(i, existing);
    remaining -= move;
  }

  for (let i = start; i <= end && remaining > 0; i++) {
    if (container.getItem(i)) continue;
    const copy = stack.clone();
    copy.amount = remaining;
    container.setItem(i, copy);
    remaining = 0;
  }

  return stack.amount - remaining;
}

function ejectContainer(container, dimension, location) {
  for (let i = 0; i < container.size; i++) {
    let item;
    try {
      item = container.getItem(i);
    } catch {
      continue;
    }
    if (!item) continue;
    try {
      dimension.spawnItem(item, location);
      container.setItem(i, undefined);
    } catch (err) {
      logErr("eject", err);
    }
  }
}

function distanceSq(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return dx * dx + dy * dy + dz * dz;
}

function cardinalDirection(block) {
  try {
    return block.permutation.getState("minecraft:cardinal_direction") ?? "south";
  } catch {
    return "south";
  }
}

function yawFor(block) {
  switch (cardinalDirection(block)) {
    case "north":
      return 180;
    case "east":
      return 270;
    case "west":
      return 90;
    default:
      return 0;
  }
}

function vstupOffset(block) {
  switch (cardinalDirection(block)) {
    case "north":
      return { x: 1, y: 0, z: 0 };
    case "south":
      return { x: -1, y: 0, z: 0 };
    case "east":
      return { x: 0, y: 0, z: 1 };
    case "west":
      return { x: 0, y: 0, z: -1 };
    default:
      return { x: -1, y: 0, z: 0 };
  }
}

function setBlockStatus(block, status) {
  try {
    const permutation = block.permutation;
    if (permutation.getState("filtrovna:status") !== status) {
      block.setPermutation(permutation.withState("filtrovna:status", status));
    }
  } catch {}
}

function setBlink(block, enabled) {
  try {
    const permutation = block.permutation;
    const value = enabled ? "on" : "off";
    if (permutation.getState("filtrovna:blink") !== value) {
      block.setPermutation(permutation.withState("filtrovna:blink", value));
    }
  } catch {}
}

function setGolemStatus(golem, status) {
  try {
    if (golem.getProperty("filtrovna:status") !== status) {
      golem.setProperty("filtrovna:status", status);
    }
  } catch {}
}

const ACTION_SOUNDS = {
  processing: { sound: "mob.copper_golem.spin", volume: 0.28, pitch: 1.2 },
  match: { sound: "filtrovna.sort_match", volume: 0.55, pitch: 1.0 },
  ne: { sound: "filtrovna.sort_ne", volume: 0.5, pitch: 1.0 },
  drop: { sound: "filtrovna.sort_drop", volume: 0.45, pitch: 1.0 },
  stuck: { sound: "mob.copper_golem.hurt", volume: 0.3, pitch: 0.75 },
};
const idleSoundAt = new Map();
const miniTakeAt = new Map();

function playActionSound(golem, status) {
  const action = ACTION_SOUNDS[status];
  if (!action) return;
  try {
    golem.dimension.playSound(action.sound, golem.location, {
      volume: action.volume,
      pitch: action.pitch,
    });
  } catch {}
}

function maybeIdleSound(block, golem) {
  const key = filterKey(block);
  const now = Date.now();
  if (now < (idleSoundAt.get(key) ?? 0)) return;
  idleSoundAt.set(key, now + 12000 + Math.random() * 10000);
  try {
    golem.dimension.playSound("mob.copper_golem.spin", golem.location, {
      volume: 0.14,
      pitch: 1.35,
    });
  } catch {}
}

function setStatus(block, golem, status) {
  const key = filterKey(block);
  if (filterStatus.get(key) === status) {
    if (golem && status === "idle") maybeIdleSound(block, golem);
    return;
  }
  filterStatus.set(key, status);
  setBlockStatus(block, status);
  if (golem) setGolemStatus(golem, status);
  if (status !== "stuck") setBlink(block, false);
  if (golem) playActionSound(golem, status);
  if (golem && status === "idle") maybeIdleSound(block, golem);
  if (status === "idle") {
    try {
      setBlockDynamic(block, "filtrovna:stuck_ticks", 0);
    } catch {}
  }
}

function getGolem(block) {
  const key = filterKey(block);
  const cached = golemCache.get(key);
  if (cached && cached.isValid && cached.typeId === INSIDE_ID) {
    try {
      if (cached.dimension.id === block.dimension.id) return cached;
    } catch {}
  }
  golemCache.delete(key);
  let id;
  try {
    id = getBlockDynamic(block, "filtrovna:golem_id");
  } catch {
    return undefined;
  }
  if (typeof id !== "string") return undefined;
  let entity;
  try {
    entity = world.getEntity(id);
  } catch {
    return undefined;
  }
  if (!entity || !entity.isValid || entity.typeId !== INSIDE_ID) return undefined;
  try {
    if (entity.dimension.id !== block.dimension.id) return undefined;
  } catch {
    return undefined;
  }
  golemCache.set(key, entity);
  return entity;
}

function keepGolemInPlace(golem, block) {
  const target = { x: block.x + 0.5, y: block.y + 0.07, z: block.z + 0.5 };
  try {
    if (distanceSq(golem.location, target) > 0.04) {
      golem.teleport(target);
    }
    const yaw = yawFor(block);
    const rotation = golem.getRotation();
    if (Math.abs(rotation.y - yaw) > 1) {
      golem.setRotation({ x: 0, y: yaw });
    }
  } catch {}
}

function maybeKeepGolem(golem, block) {
  const key = filterKey(block);
  const now = system.currentTick;
  if ((golemCheckAt.get(key) ?? -20) > now - 20) return;
  golemCheckAt.set(key, now);
  keepGolemInPlace(golem, block);
}

function tagInsideGolem(golem, key) {
  try {
    golem.setDynamicProperty("filtrovna:filter_key", key);
  } catch {}
}

function cleanupDuplicateGolems(block, keep, dimension) {
  const key = filterKey(block);
  const center = { x: block.x + 0.5, y: block.y + 0.5, z: block.z + 0.5 };
  const nearby = safeGetEntities(dimension, {
    type: INSIDE_ID,
    location: center,
    maxDistance: 0.9,
  });
  for (const golem of nearby) {
    if (!golem.isValid || golem.id === keep.id) continue;
    let otherKey;
    try {
      otherKey = golem.getDynamicProperty("filtrovna:filter_key");
    } catch {}
    if (otherKey && otherKey !== key) continue;
    lastHeld.delete(golem.id);
    safeRemove(golem);
  }
}

function maybeCleanupDuplicates(block, keep, dimension) {
  const key = filterKey(block);
  const now = system.currentTick;
  if ((lastDupCheck.get(key) ?? -100) > now - 100) return;
  lastDupCheck.set(key, now);
  cleanupDuplicateGolems(block, keep, dimension);
}

function ensureFilter(block, dimension, spawnIfMissing) {
  if (!block || block.typeId !== FILTER_ID) return undefined;

  const key = filterKey(block);
  const existing = getGolem(block);
  if (existing) {
    let existingKey;
    try {
      existingKey = existing.getDynamicProperty("filtrovna:filter_key");
    } catch {}
    if (!existingKey || existingKey === key) {
      if (existingKey !== key) tagInsideGolem(existing, key);
      maybeKeepGolem(existing, block);
      maybeCleanupDuplicates(block, existing, dimension);
      return existing;
    }
    golemCache.delete(key);
    try {
      setBlockDynamic(block, "filtrovna:golem_id", undefined);
    } catch {}
  }

  const center = { x: block.x + 0.5, y: block.y + 0.07, z: block.z + 0.5 };
  const nearby = safeGetEntities(dimension, {
    type: INSIDE_ID,
    location: center,
    maxDistance: 0.9,
  });
  if (nearby.length > 0) {
    const adopted = nearby[0];
    tagInsideGolem(adopted, key);
    golemCache.set(key, adopted);
    try {
      setBlockDynamic(block, "filtrovna:golem_id", adopted.id);
    } catch {}
    keepGolemInPlace(adopted, block);
    cleanupDuplicateGolems(block, adopted, dimension);
    return adopted;
  }
  if (!spawnIfMissing || !worldReady) return undefined;

  const graceUntil = spawnGrace.get(key);
  if (graceUntil && system.currentTick < graceUntil) return undefined;
  spawnGrace.delete(key);

  const now = system.currentTick;
  const blockedUntil = spawnCooldown.get(key) ?? 0;
  if (blockedUntil > now) return undefined;

  const position = { x: block.x + 0.5, y: block.y + 0.07, z: block.z + 0.5 };
  let golem;
  try {
    golem = dimension.spawnEntity(INSIDE_ID, position);
  } catch {
    try {
      golem = dimension.spawnEntity(INSIDE_ID, { x: position.x, y: block.y + 1.05, z: position.z });
      golem.teleport(position);
    } catch (err) {
      spawnCooldown.set(key, now + 100);
      logErr("spawnInside", err);
      return undefined;
    }
  }

  try {
    golem.setRotation({ x: 0, y: yawFor(block) });
    golem.setProperty("filtrovna:status", "idle");
    golem.setDynamicProperty("filtrovna:block", key);
    tagInsideGolem(golem, key);
    setBlockDynamic(block, "filtrovna:golem_id", golem.id);
    golemCache.set(key, golem);
  } catch (err) {
    logErr("initInside", err);
  }
  cleanupDuplicateGolems(block, golem, dimension);
  return golem;
}

function onFilterPlaced(block, dimension) {
  if (!block || block.typeId !== FILTER_ID) return;
  worldReady = true;
  const placedKey = filterKey(block);
  filterKeys.add(placedKey);
  resetFilterRuntime(placedKey);
  spawnGrace.delete(placedKey);
  saveFilterKeys();
  const golem = ensureFilter(block, dimension, true);
  if (golem) setStatus(block, golem, "idle");
  try {
    setBlockDynamic(block, "filtrovna:stuck_ticks", 0);
    setBlockDynamic(block, "filtrovna:drop_until", 0);
  } catch {}
}

function onFilterBroken(block, dimension) {
  const key = filterKey(block);
  forgetFilter(key);
  saveFilterKeys();
  const center = { x: block.x + 0.5, y: block.y + 0.5, z: block.z + 0.5 };
  const golems = safeGetEntities(dimension, {
    type: INSIDE_ID,
    location: center,
    maxDistance: 0.8,
  });

  try {
    const id = getBlockDynamic(block, "filtrovna:golem_id");
    if (typeof id === "string") {
      const stored = world.getEntity(id);
      if (stored && stored.isValid && stored.dimension.id === dimension.id) golems.push(stored);
    }
  } catch {}

  const seen = new Set();
  let removed = false;
  for (const golem of golems) {
    if (seen.has(golem.id)) continue;
    seen.add(golem.id);
    const inventory = getContainer(golem);
    if (inventory) {
      ejectContainer(inventory, dimension, { x: center.x, y: block.y + 0.6, z: center.z });
    }
    lastHeld.delete(golem.id);
    safeRemove(golem);
    removed = true;
  }

  if (removed) {
    try {
      dimension.spawnEntity(MINI_ID, { x: center.x, y: block.y + 1.05, z: center.z });
    } catch {}
  }
}

const FILTER_CONTAINER_IDS = new Set([
  "minecraft:chest",
  "minecraft:trapped_chest",
  "minecraft:barrel",
  "minecraft:copper_chest",
  "minecraft:exposed_copper_chest",
  "minecraft:weathered_copper_chest",
  "minecraft:oxidized_copper_chest",
  "minecraft:waxed_copper_chest",
  "minecraft:waxed_exposed_copper_chest",
  "minecraft:waxed_weathered_copper_chest",
  "minecraft:waxed_oxidized_copper_chest",
  "minecraft:hopper",
]);

function frontOffset(block) {
  switch (cardinalDirection(block)) {
    case "north":
      return { x: 0, z: -1 };
    case "south":
      return { x: 0, z: 1 };
    case "east":
      return { x: 1, z: 0 };
    case "west":
      return { x: -1, z: 0 };
    default:
      return { x: 0, z: 1 };
  }
}

function behindOffset(block) {
  const front = frontOffset(block);
  return { x: -front.x, z: -front.z };
}

function rightOffset(block) {
  const left = vstupOffset(block);
  return { x: -left.x, z: -left.z };
}

function findContainerAt(block, offset) {
  try {
    const other = block.dimension.getBlock({
      x: block.x + offset.x,
      y: block.y + (offset.y ?? 0),
      z: block.z + offset.z,
    });
    if (!other || !FILTER_CONTAINER_IDS.has(other.typeId)) return undefined;
    return other.getComponent("minecraft:inventory")?.container;
  } catch {
    return undefined;
  }
}

function getFilterChest(block) {
  return findContainerAt(block, behindOffset(block));
}

function getInputChest(block) {
  return findContainerAt(block, vstupOffset(block));
}

function getInputAbove(block) {
  return findContainerAt(block, { x: 0, y: 1, z: 0 });
}

function getNextFilter(block) {
  const right = rightOffset(block);
  try {
    const other = block.dimension.getBlock({
      x: block.x + right.x,
      y: block.y,
      z: block.z + right.z,
    });
    if (other && other.typeId === FILTER_ID) return other;
  } catch {}
  return undefined;
}

function getMatchChest(block) {
  return findContainerAt(block, { x: 0, y: -1, z: 0 });
}

function getNeChest(block) {
  return findContainerAt(block, rightOffset(block));
}

function getInputLocation(block) {
  const left = vstupOffset(block);
  return {
    x: block.x + 0.5 + left.x,
    y: block.y + 0.5,
    z: block.z + 0.5 + left.z,
  };
}

function filterHas(container, typeId) {
  for (let i = 0; i < container.size; i++) {
    const filter = container.getItem(i);
    if (filter && filter.typeId === typeId) return true;
  }
  return false;
}

function filterIsEmpty(container) {
  for (let i = 0; i < container.size; i++) {
    if (container.getItem(i)) return false;
  }
  return true;
}

function findGroundItem(block, dimension) {
  const location = getInputLocation(block);
  let best;
  for (const entity of safeGetEntities(dimension, {
    type: "minecraft:item",
    location,
    maxDistance: 1.5,
  })) {
    let item;
    try {
      item = entity.getComponent("minecraft:item")?.itemStack;
    } catch {
      continue;
    }
    if (!item) continue;
    const d = distanceSq(entity.location, location);
    if (!best || d < best.distance) best = { entity, item, distance: d };
  }
  return best;
}

function consumeGroundItem(entity, amount) {
  try {
    const component = entity.getComponent("minecraft:item");
    const current = component?.itemStack;
    if (!current) return;
    if (amount >= current.amount) {
      safeRemove(entity);
      return;
    }
    const copy = current.clone();
    copy.amount -= amount;
    component.itemStack = copy;
  } catch (err) {
    logErr("consumeGround", err);
  }
}

function containerSource(container) {
  if (!container) return undefined;
  const slot = firstNonEmpty(container, 0, container.size - 1);
  if (slot < 0) return undefined;
  const item = container.getItem(slot);
  if (!item) return undefined;
  return {
    item,
    consume(amount) {
      const current = container.getItem(slot);
      if (!current) return;
      if (amount >= current.amount) container.setItem(slot, undefined);
      else {
        const copy = current.clone();
        copy.amount -= amount;
        container.setItem(slot, copy);
      }
    },
  };
}

function getInputSource(block, dimension) {
  for (const container of [getInputChest(block), getInputAbove(block)]) {
    const source = containerSource(container);
    if (source) return source;
  }

  const golem = getGolem(block);
  const buffered = containerSource(golem ? getContainer(golem) : undefined);
  if (buffered) return buffered;

  const ground = findGroundItem(block, dimension);
  if (!ground) return undefined;
  return {
    item: ground.item,
    consume(amount) {
      consumeGroundItem(ground.entity, amount);
    },
  };
}

function outputDropLocation(block, matched) {
  if (matched) {
    return { x: block.x + 0.5, y: block.y - 0.3, z: block.z + 0.5 };
  }
  const right = rightOffset(block);
  return {
    x: block.x + 0.5 + right.x * 0.8,
    y: block.y + 0.5,
    z: block.z + 0.5 + right.z * 0.8,
  };
}

function isSpaceFree(dimension, location) {
  try {
    const block = dimension.getBlock({
      x: Math.floor(location.x),
      y: Math.floor(location.y),
      z: Math.floor(location.z),
    });
    if (!block) return true;
    return block.isAir || block.isLiquid;
  } catch {
    return true;
  }
}

function tickFilter(block, dimension) {
  if (!block || block.typeId !== FILTER_ID) return;

  const golem = ensureFilter(block, dimension, true);
  if (!golem) return;

  const filterChest = getFilterChest(block);
  if (!filterChest) {
    setHeldItem(golem, undefined);
    setStatus(block, golem, "idle");
    return;
  }

  const key = filterKey(block);
  const now = system.currentTick;
  const pending = filterPending.get(key);

  if (pending) {
    if (now < pending.at) return;
    const source = getInputSource(block, dimension);
    if (!source) {
      filterPending.delete(key);
      setHeldItem(golem, undefined);
      setStatus(block, golem, "idle");
      return;
    }
    const item = source.item;
    setHeldItem(golem, item);
    const matched = filterIsEmpty(filterChest) || filterHas(filterChest, item.typeId);
    const outputChest = matched ? getMatchChest(block) : getNeChest(block);

    let moved = 0;
    if (outputChest) {
      moved = insertIntoSection(outputChest, 0, outputChest.size - 1, item);
    }
    if (moved > 0) {
      source.consume(moved);
      filterPending.delete(key);
      filterCooldowns.set(key, now + FILTER_OUTPUT_TICKS);
      setHeldItem(golem, undefined);
      setStatus(block, golem, matched ? "match" : "ne");
      try {
        setBlockDynamic(block, "filtrovna:stuck_ticks", 0);
      } catch {}
      return;
    }

    if (!matched) {
      const next = getNextFilter(block);
      if (next) {
        filterNext.set(filterKey(next), 0);
        const nextGolem = ensureFilter(next, dimension, true);
        const nextBuffer = nextGolem ? getContainer(nextGolem) : undefined;
        const forwarded = nextBuffer
          ? insertIntoSection(nextBuffer, 0, nextBuffer.size - 1, item)
          : 0;
        if (forwarded > 0) {
          source.consume(forwarded);
          filterPending.delete(key);
          filterCooldowns.set(key, now + FILTER_OUTPUT_TICKS);
          setHeldItem(golem, undefined);
          setStatus(block, golem, "ne");
          try {
            setBlockDynamic(block, "filtrovna:stuck_ticks", 0);
          } catch {}
          return;
        }
      }
    }

    const dropLocation = outputDropLocation(block, matched);
    let stuck = 0;
    try {
      stuck = Number(getBlockDynamic(block, "filtrovna:stuck_ticks") ?? 0) || 0;
    } catch {}

    if (!isSpaceFree(dimension, dropLocation)) {
      stuck++;
      try {
        setBlockDynamic(block, "filtrovna:stuck_ticks", stuck);
      } catch {}
      filterPending.delete(key);
      filterCooldowns.set(key, now + FILTER_STUCK_TICKS);
      setStatus(block, golem, "stuck");
      setBlink(block, Math.floor(stuck / 5) % 2 === 0);
      return;
    }

    try {
      dimension.spawnItem(item, dropLocation);
      source.consume(item.amount);
      filterPending.delete(key);
      filterCooldowns.set(key, now + FILTER_OUTPUT_TICKS);
      setHeldItem(golem, undefined);
      setStatus(block, golem, "drop");
      try {
        setBlockDynamic(block, "filtrovna:stuck_ticks", 0);
        setBlockDynamic(block, "filtrovna:drop_until", Date.now() + 1000);
      } catch {}
    } catch (err) {
      logErr("drop", err);
      stuck++;
      try {
        setBlockDynamic(block, "filtrovna:stuck_ticks", stuck);
      } catch {}
      filterPending.delete(key);
      filterCooldowns.set(key, now + FILTER_STUCK_TICKS);
      setStatus(block, golem, "stuck");
      setBlink(block, Math.floor(stuck / 5) % 2 === 0);
    }
    return;
  }

  if (now < (filterCooldowns.get(key) ?? 0)) return;

  const source = getInputSource(block, dimension);
  if (!source) {
    let dropUntil = 0;
    try {
      dropUntil = Number(getBlockDynamic(block, "filtrovna:drop_until") ?? 0) || 0;
    } catch {}
    setHeldItem(golem, undefined);
    setStatus(block, golem, dropUntil > Date.now() ? "drop" : "idle");
    return;
  }

  filterPending.set(key, { at: now + FILTER_INSPECT_TICKS });
  setHeldItem(golem, source.item);
  try {
    setBlockDynamic(block, "filtrovna:drop_until", 0);
  } catch {}
  setStatus(block, golem, "processing");
}

function applyOxidation(golem, level) {
  const factor = OXIDATION_FACTOR[level] ?? 1;
  try {
    golem.getComponent("minecraft:movement")?.setCurrentValue(BASE_SPEED * factor);
  } catch {}
}

function tickOxidation(golem, dimension) {
  let now = 0;
  try {
    now = Date.now();
  } catch {}

  let next = 0;
  try {
    next = Number(golem.getDynamicProperty("filtrovna:next_oxidation") ?? 0) || 0;
  } catch {}

  if (next === 0) {
    try {
      golem.setDynamicProperty("filtrovna:next_oxidation", now + OXIDATION_INTERVAL_MS);
    } catch {}
    return;
  }
  if (now < next) return;

  try {
    golem.setDynamicProperty("filtrovna:next_oxidation", now + OXIDATION_INTERVAL_MS);
  } catch {}

  let waxed = false;
  try {
    waxed = golem.getProperty("filtrovna:is_waxed") === true;
  } catch {}
  if (waxed) return;

  let level = "unoxidized";
  try {
    level = golem.getProperty("filtrovna:oxidation_level") ?? "unoxidized";
  } catch {}
  const index = OXIDATION.indexOf(level);
  if (index < 0 || index >= OXIDATION.length - 1) return;
  if (Math.random() > OXIDATION_CHANCE) return;

  const nextLevel = OXIDATION[index + 1];
  try {
    golem.setProperty("filtrovna:oxidation_level", nextLevel);
  } catch {
    return;
  }
  applyOxidation(golem, nextLevel);
  try {
    dimension.playSound(
      nextLevel === "oxidized"
        ? "mob.copper_golem.oxidized.spin"
        : "mob.copper_golem.weathered.spin",
      golem.location,
      { volume: 1, pitch: 1 },
    );
  } catch {}
}

function findNearbyFilter(golem, dimension) {
  let best;

  for (const inside of safeGetEntities(dimension, {
    type: INSIDE_ID,
    location: golem.location,
    maxDistance: 4,
  })) {
    const location = inside.location;
    const block = dimension.getBlock({
      x: Math.floor(location.x),
      y: Math.floor(location.y),
      z: Math.floor(location.z),
    });
    if (!block || block.typeId !== FILTER_ID) continue;
    const d = distanceSq(golem.location, {
      x: block.x + 0.5,
      y: block.y + 0.5,
      z: block.z + 0.5,
    });
    if (!best || d < best.distance) best = { block, distance: d };
  }
  if (best) return best;

  const base = {
    x: Math.floor(golem.location.x),
    y: Math.floor(golem.location.y),
    z: Math.floor(golem.location.z),
  };
  for (let dx = -2; dx <= 2; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dz = -2; dz <= 2; dz++) {
        const block = dimension.getBlock({ x: base.x + dx, y: base.y + dy, z: base.z + dz });
        if (!block || block.typeId !== FILTER_ID) continue;
        const d = distanceSq(golem.location, {
          x: block.x + 0.5,
          y: block.y + 0.5,
          z: block.z + 0.5,
        });
        if (!best || d < best.distance) best = { block, distance: d };
      }
    }
  }
  return best;
}

function isCopperChest(typeId) {
  return typeId.startsWith("minecraft:") && typeId.includes("copper_chest");
}

function isDirectFilterChest(block) {
  const offsets = [
    { x: 1, y: 0, z: 0 },
    { x: -1, y: 0, z: 0 },
    { x: 0, y: 1, z: 0 },
    { x: 0, y: -1, z: 0 },
    { x: 0, y: 0, z: 1 },
    { x: 0, y: 0, z: -1 },
  ];
  for (const offset of offsets) {
    let filter;
    try {
      filter = block.dimension.getBlock({
        x: block.x + offset.x,
        y: block.y + offset.y,
        z: block.z + offset.z,
      });
    } catch {
      continue;
    }
    if (!filter || filter.typeId !== FILTER_ID) continue;
    const positions = [
      behindOffset(filter),
      vstupOffset(filter),
      rightOffset(filter),
      { x: 0, y: -1, z: 0 },
      { x: 0, y: 1, z: 0 },
    ];
    for (const position of positions) {
      if (
        block.x === filter.x + position.x &&
        block.y === filter.y + (position.y ?? 0) &&
        block.z === filter.z + position.z
      ) {
        return true;
      }
    }
  }
  return false;
}

function isFilterChestBlock(block) {
  if (isDirectFilterChest(block)) return true;
  for (const offset of [
    { x: 1, y: 0, z: 0 },
    { x: -1, y: 0, z: 0 },
    { x: 0, y: 0, z: 1 },
    { x: 0, y: 0, z: -1 },
  ]) {
    let neighbor;
    try {
      neighbor = block.dimension.getBlock({
        x: block.x + offset.x,
        y: block.y,
        z: block.z + offset.z,
      });
    } catch {
      continue;
    }
    if (neighbor && FILTER_CONTAINER_IDS.has(neighbor.typeId) && isDirectFilterChest(neighbor)) {
      return true;
    }
  }
  return false;
}

function findNearbyChest(golem, dimension) {
  const base = {
    x: Math.floor(golem.location.x),
    y: Math.floor(golem.location.y),
    z: Math.floor(golem.location.z),
  };
  let best;

  for (let dx = -3; dx <= 3; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dz = -3; dz <= 3; dz++) {
        const block = dimension.getBlock({ x: base.x + dx, y: base.y + dy, z: base.z + dz });
        if (!block) continue;
        if (!isCopperChest(block.typeId) && block.typeId !== "minecraft:ender_chest") continue;
        if (isFilterChestBlock(block)) continue;
        if (block.typeId === "minecraft:ender_chest") {
          let ownerId;
          try {
            ownerId = golem.getDynamicProperty("filtrovna:owner");
          } catch {}
          if (typeof ownerId !== "string") continue;
          let owner;
          try {
            owner = world.getEntity(ownerId);
          } catch {}
          if (!owner || !owner.isValid || owner.dimension.id !== dimension.id) continue;
          const chestCenter = { x: block.x + 0.5, y: block.y + 0.5, z: block.z + 0.5 };
          if (distanceSq(owner.location, chestCenter) > 256) continue;
        }
        let container;
        try {
          container = block.getComponent("minecraft:inventory")?.container;
        } catch {}
        if (!container || countItems(container) === 0) continue;
        const d = distanceSq(golem.location, {
          x: block.x + 0.5,
          y: block.y + 0.5,
          z: block.z + 0.5,
        });
        if (!best || d < best.distance) best = { container, distance: d };
      }
    }
  }
  return best?.container;
}

function takeFromContainer(source, destination, maximum) {
  let taken = 0;
  for (let i = 0; i < source.size && taken < maximum; i++) {
    let item;
    try {
      item = source.getItem(i);
    } catch {
      continue;
    }
    if (!item) continue;

    const wanted = Math.min(item.amount, maximum - taken);
    const copy = item.clone();
    copy.amount = wanted;

    let leftover;
    try {
      leftover = destination.addItem(copy);
    } catch {
      break;
    }
    const moved = wanted - (leftover ? leftover.amount : 0);
    if (moved <= 0) continue;

    try {
      if (item.amount === moved) source.setItem(i, undefined);
      else {
        item.amount -= moved;
        source.setItem(i, item);
      }
    } catch {
      continue;
    }
    taken += moved;
  }
  return taken;
}

function tickMiniGolem(golem, dimension) {
  if (!golem.isValid) {
    miniTakeAt.delete(golem.id);
    lastHeld.delete(golem.id);
    return;
  }
  const now = Date.now();

  const inventory = getContainer(golem);
  if (!inventory) return;

  const carrying = countItems(inventory) > 0;
  setHeldItem(golem, carrying ? firstItem(inventory) : undefined);
  let wasCarrying = false;
  try {
    wasCarrying = golem.getDynamicProperty("filtrovna:carrying") === true;
  } catch {}

  if (carrying !== wasCarrying) {
    try {
      golem.setDynamicProperty("filtrovna:carrying", carrying);
    } catch {}
    try {
      golem.triggerEvent(carrying ? "filtrovna:become_carrying" : "filtrovna:become_empty");
    } catch {}
    if (!carrying) {
      miniTakeAt.set(golem.id, now + 2000 + Math.random() * 3000);
    }
  }
  if (!carrying && !miniTakeAt.has(golem.id)) {
    miniTakeAt.set(golem.id, now + 2000 + Math.random() * 3000);
  }

  if (carrying) {
    const found = findNearbyFilter(golem, dimension);
    if (found) {
      const offset = vstupOffset(found.block);
      const side = {
        x: found.block.x + 0.5 + offset.x,
        y: found.block.y + 0.5,
        z: found.block.z + 0.5 + offset.z,
      };
      if (distanceSq(golem.location, side) <= 12.25) {
        const inside = ensureFilter(found.block, dimension, true);
        const inputs = [getInputChest(found.block), getInputAbove(found.block)].filter(Boolean);
        let moved = 0;
        for (let i = 0; i < inventory.size; i++) {
          const item = inventory.getItem(i);
          if (!item) continue;
          if (inputs.length > 0) {
            let remaining = item.amount;
            for (const container of inputs) {
              const amount = insertIntoSection(container, 0, container.size - 1, item);
              if (amount > 0) {
                remaining -= amount;
                moved += amount;
                if (remaining <= 0) break;
              }
            }
            if (remaining < item.amount) {
              if (remaining <= 0) inventory.setItem(i, undefined);
              else {
                item.amount = remaining;
                inventory.setItem(i, item);
              }
            }
            if (inputs.every((container) => container.emptySlotsCount === 0)) break;
          } else {
            try {
              dimension.spawnItem(item.clone(), getInputLocation(found.block));
              inventory.setItem(i, undefined);
              moved += item.amount;
            } catch {}
          }
        }
        if (moved > 0) {
          filterNext.set(filterKey(found.block), 0);
          setStatus(found.block, inside, "processing");
          try {
            dimension.playSound(
              "mob.copper_golem.chest_interaction.put_item",
              golem.location,
              { volume: 0.8, pitch: 1 },
            );
          } catch {}
        }
      }
    }
  } else {
    const source = findNearbyChest(golem, dimension);
    if (source && now >= (miniTakeAt.get(golem.id) ?? 0)) {
      const taken = takeFromContainer(source, inventory, MAX_CARRY);
      if (taken > 0) {
        miniTakeAt.set(golem.id, now + 2500 + Math.random() * 3000);
        try {
          dimension.playSound(
            "mob.copper_golem.chest_interaction.take_item",
            golem.location,
            { volume: 0.8, pitch: 1 },
          );
        } catch {}
      }
    }
  }

  tickOxidation(golem, dimension);
}

function cleanupWorld() {
  for (const key of [...filterKeys]) {
    const parsed = parseFilterKey(key);
    if (!parsed) {
      forgetFilter(key);
      continue;
    }
    const target = getFilterBlock(parsed);
    if (!target || !target.block) continue;
    if (target.block.typeId !== FILTER_ID) {
      forgetFilter(key);
      continue;
    }
    ensureFilter(target.block, target.dimension, true);
  }

  for (const player of world.getPlayers()) {
    const dimension = player.dimension;
    const base = {
      x: Math.floor(player.location.x),
      y: Math.floor(player.location.y),
      z: Math.floor(player.location.z),
    };
    for (let dx = -8; dx <= 8; dx++) {
      for (let dy = -8; dy <= 8; dy++) {
        for (let dz = -8; dz <= 8; dz++) {
          let block;
          try {
            block = dimension.getBlock({ x: base.x + dx, y: base.y + dy, z: base.z + dz });
          } catch {
            continue;
          }
          if (!block || block.typeId !== FILTER_ID) continue;
          const key = filterKey(block);
          if (filterKeys.has(key)) continue;
          filterKeys.add(key);
          spawnGrace.set(key, system.currentTick + 200);
          ensureFilter(block, dimension, true);
        }
      }
    }
  }

  for (const dimensionId of DIMENSIONS) {
    let dimension;
    try {
      dimension = world.getDimension(dimensionId);
    } catch {
      continue;
    }

    for (const golem of safeGetEntities(dimension, { type: INSIDE_ID })) {
      const location = golem.location;
      const block = dimension.getBlock({
        x: Math.floor(location.x),
        y: Math.floor(location.y),
        z: Math.floor(location.z),
      });
      if (!block) continue;
      if (block.typeId !== FILTER_ID) {
        const inventory = getContainer(golem);
        if (inventory) ejectContainer(inventory, dimension, golem.location);
        try {
          dimension.spawnEntity(MINI_ID, golem.location);
        } catch {}
        lastHeld.delete(golem.id);
        safeRemove(golem);
        continue;
      }
      filterKeys.add(filterKey(block));
      try {
        setBlockDynamic(block, "filtrovna:golem_id", golem.id);
      } catch {}
      keepGolemInPlace(golem, block);
    }

    for (const golem of safeGetEntities(dimension, { type: MINI_ID })) {
      let level = "unoxidized";
      try {
        level = golem.getProperty("filtrovna:oxidation_level") ?? "unoxidized";
      } catch {}
      applyOxidation(golem, level);

      const inventory = getContainer(golem);
      const carrying = !!inventory && countItems(inventory) > 0;
      let wasCarrying = false;
      try {
        wasCarrying = golem.getDynamicProperty("filtrovna:carrying") === true;
      } catch {}
      if (carrying !== wasCarrying) {
        try {
          golem.setDynamicProperty("filtrovna:carrying", carrying);
          golem.triggerEvent(carrying ? "filtrovna:become_carrying" : "filtrovna:become_empty");
        } catch {}
      }
    }
  }

  saveFilterKeys();
}

function getHeldItem(player) {
  try {
    return player.getComponent("minecraft:equippable")?.getEquipment(EquipmentSlot.Mainhand);
  } catch {
    return undefined;
  }
}

function consumeHeldItem(player, held, amount) {
  if (!held || amount <= 0) return;
  try {
    const equippable = player.getComponent("minecraft:equippable");
    if (!equippable) return;
    for (const slot of [EquipmentSlot.Mainhand, EquipmentSlot.Offhand]) {
      const item = equippable.getEquipment(slot);
      if (!item || item.typeId !== held.typeId) continue;
      if (item.amount <= amount) equippable.setEquipment(slot, undefined);
      else {
        const copy = item.clone();
        copy.amount -= amount;
        equippable.setEquipment(slot, copy);
      }
      return;
    }
  } catch (err) {
    logErr("consumeHeld", err);
  }
}

function damageHeldItem(player, held, amount) {
  if (!held || amount <= 0) return;
  try {
    const equippable = player.getComponent("minecraft:equippable");
    if (!equippable) return;
    for (const slot of [EquipmentSlot.Mainhand, EquipmentSlot.Offhand]) {
      const item = equippable.getEquipment(slot);
      if (!item || item.typeId !== held.typeId) continue;
      const copy = item.clone();
      const durability = copy.getComponent("minecraft:durability");
      if (!durability) return;
      durability.damage = Math.min(durability.maxDurability, durability.damage + amount);
      if (durability.damage >= durability.maxDurability) equippable.setEquipment(slot, undefined);
      else equippable.setEquipment(slot, copy);
      return;
    }
  } catch (err) {
    logErr("damageHeld", err);
  }
}

const STATUS_TEXT = {
  idle: "nečinný",
  processing: "zpracovává",
  match: "třídí",
  ne: "odmítá",
  drop: "vyhazuje",
  stuck: "zaseknutý",
};

function insertHeldItem(player, block, golem, held) {
  if (!held) return;
  const inputs = [getInputChest(block), getInputAbove(block)].filter(Boolean);
  for (const container of inputs) {
    const moved = insertIntoSection(container, 0, container.size - 1, held);
    if (moved > 0) {
      consumeHeldItem(player, held, moved);
      player.sendMessage({ translate: "filtrovna.msg.inserted", with: [String(moved)] });
      return;
    }
  }
  if (inputs.length > 0) {
    player.sendMessage({ translate: "filtrovna.msg.input_full" });
    return;
  }
  try {
    block.dimension.spawnItem(held.clone(), getInputLocation(block));
    consumeHeldItem(player, held, held.amount);
    player.sendMessage({ translate: "filtrovna.msg.inserted", with: [String(held.amount)] });
  } catch (err) {
    logErr("insertHeld", err);
  }
}

function showFilterStatus(player, block, golem) {
  const filterChest = getFilterChest(block);
  const inputChest = getInputChest(block);
  const inputAbove = getInputAbove(block);
  const matchChest = getMatchChest(block);
  const neChest = getNeChest(block);
  const buffer = golem ? getContainer(golem) : undefined;
  const ground = inputChest || inputAbove ? undefined : findGroundItem(block, block.dimension);

  let status = "idle";
  try {
    status = block.permutation.getState("filtrovna:status") ?? "idle";
  } catch {}

  const filterInfo = filterChest ? `${countItems(filterChest)} ks` : "§cchybí";
  const inputInfo = inputChest
    ? `${countItems(inputChest)} ks (vlevo)`
    : inputAbove
      ? `${countItems(inputAbove)} ks (nad blokem)`
      : buffer && countItems(buffer) > 0
        ? `${countItems(buffer)} ks (předáno z předchozího filtru)`
        : ground
          ? "předmět na zemi"
          : "prázdno";
  const matchInfo = matchChest ? `${countItems(matchChest)} ks` : "vyhazuje dolů";
  const neInfo = neChest ? `${countItems(neChest)} ks` : "posílá dalšímu filtru / vyhazuje vpravo";
  const hint = filterChest
    ? "§7Za blokem = filtr, vlevo/nahoře = vstup, dole = MATCH, vpravo = NE. Lze použít truhly i násypky.§r"
    : "§cPolož truhlu nebo násypku přímo za blok — ta drží filtrační vzory.§r";

  player.sendMessage(
    `§6Filtrovna§r\nStav: §e${STATUS_TEXT[status] ?? status}§r\n` +
      `Filtr (za blokem): §f${filterInfo}§r\n` +
      `Vstup: §f${inputInfo}§r\n` +
      `MATCH (dole): §f${matchInfo}§r\n` +
      `NE (vpravo): §f${neInfo}§r\n` +
      hint,
  );
}

function validRange(start, end, max) {
  return (
    Number.isInteger(start) &&
    Number.isInteger(end) &&
    start >= 0 &&
    end < max &&
    start <= end
  );
}

function findNearestFilterBlock(dimension, location, radius) {
  let best;
  for (const inside of safeGetEntities(dimension, {
    type: INSIDE_ID,
    location,
    maxDistance: radius,
  })) {
    const position = inside.location;
    const block = dimension.getBlock({
      x: Math.floor(position.x),
      y: Math.floor(position.y),
      z: Math.floor(position.z),
    });
    if (!block || block.typeId !== FILTER_ID) continue;
    const d = distanceSq(location, {
      x: block.x + 0.5,
      y: block.y + 0.5,
      z: block.z + 0.5,
    });
    if (!best || d < best.distance) best = { block, distance: d };
  }
  if (best) return best.block;

  const base = {
    x: Math.floor(location.x),
    y: Math.floor(location.y),
    z: Math.floor(location.z),
  };
  const reach = Math.min(6, Math.max(1, Math.floor(radius)));
  for (let dx = -reach; dx <= reach; dx++) {
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dz = -reach; dz <= reach; dz++) {
        const block = dimension.getBlock({ x: base.x + dx, y: base.y + dy, z: base.z + dz });
        if (!block || block.typeId !== FILTER_ID) continue;
        const d = distanceSq(location, {
          x: block.x + 0.5,
          y: block.y + 0.5,
          z: block.z + 0.5,
        });
        if (!best || d < best.distance) best = { block, distance: d };
      }
    }
  }
  return best?.block;
}

function resolveTargetBlock(event) {
  const sourceBlock = event.sourceBlock;
  if (sourceBlock?.typeId === FILTER_ID) return sourceBlock;
  if (sourceBlock) {
    const near = findNearestFilterBlock(
      sourceBlock.dimension,
      { x: sourceBlock.x + 0.5, y: sourceBlock.y + 0.5, z: sourceBlock.z + 0.5 },
      8,
    );
    if (near) return near;
  }

  const sourceEntity = event.sourceEntity;
  if (sourceEntity?.typeId === "minecraft:player") {
    try {
      const hit = sourceEntity.getBlockFromViewDirection({
        maxDistance: 8,
        includeLiquidBlocks: false,
        includePassableBlocks: false,
      });
      if (hit?.block?.typeId === FILTER_ID) return hit.block;
    } catch {}
    return findNearestFilterBlock(sourceEntity.dimension, sourceEntity.location, 16);
  }
  return undefined;
}

function sendFeedback(player, message) {
  if (player) {
    player.sendMessage(message);
  } else {
    try {
      console.warn(`[Filtrovna] ${message?.translate ?? JSON.stringify(message)}`);
    } catch {}
  }
}

world.afterEvents.playerPlaceBlock.subscribe((event) => {
  if (event.block?.typeId !== FILTER_ID) return;
  system.run(() => {
    try {
      onFilterPlaced(event.block, event.dimension);
    } catch (err) {
      logErr("place", err);
    }
  });
});

world.afterEvents.playerBreakBlock.subscribe((event) => {
  if (event.brokenBlockPermutation?.type?.id !== FILTER_ID) return;
  system.run(() => {
    try {
      onFilterBroken(event.block, event.dimension);
    } catch (err) {
      logErr("break", err);
    }
  });
});

world.afterEvents.worldLoad.subscribe(() => {
  system.run(() => {
    try {
      loadFilterKeys();
      for (const key of filterKeys) {
        spawnGrace.set(key, system.currentTick + 200);
      }
      worldReady = true;
      cleanupWorld();
    } catch (err) {
      logErr("worldLoad", err);
    }
  });
});

world.beforeEvents.entityItemPickup.subscribe(
  (event) => {
    const entity = event.entity;
    if (entity.typeId !== MINI_ID) return;

    const inventory = getContainer(entity);
    if (!inventory) return;

    const total = countItems(inventory);
    if (total >= MAX_CARRY) {
      event.cancel = true;
      return;
    }

    const itemEntity = event.item;
    let stack;
    try {
      stack = itemEntity.getComponent("minecraft:item")?.itemStack;
    } catch {
      return;
    }
    if (!stack) return;

    const remaining = MAX_CARRY - total;
    if (stack.amount <= remaining) return;

    event.cancel = true;
    system.run(() => {
      if (!itemEntity.isValid) return;
      let current;
      try {
        current = itemEntity.getComponent("minecraft:item")?.itemStack;
      } catch {
        return;
      }
      if (!current) return;

      const copy = current.clone();
      copy.amount = Math.min(remaining, current.amount);

      let leftover;
      try {
        leftover = inventory.addItem(copy);
      } catch {
        return;
      }
      const moved = copy.amount - (leftover ? leftover.amount : 0);
      if (moved <= 0) return;

      const rest = current.amount - moved;
      const location = itemEntity.location;
      try {
        itemEntity.remove();
      } catch {}
      if (rest > 0) {
        const remainingStack = current.clone();
        remainingStack.amount = rest;
        try {
          entity.dimension.spawnItem(remainingStack, location);
        } catch {}
      }
    });
  },
  { entityFilter: { type: MINI_ID } },
);

world.afterEvents.playerInteractWithBlock.subscribe((event) => {
  if (!event.isFirstEvent) return;
  if (event.block.typeId !== FILTER_ID) return;

  const player = event.player;
  const golem = ensureFilter(event.block, event.block.dimension, true);
  if (!golem) {
    player.sendMessage({ translate: "filtrovna.msg.no_golem" });
    return;
  }

  if (event.itemStack && player.isSneaking) {
    insertHeldItem(player, event.block, golem, event.itemStack);
    return;
  }

  system.run(() => showFilterStatus(player, event.block, golem));
});

world.afterEvents.playerInteractWithEntity.subscribe((event) => {
  const target = event.target;
  if (target.typeId !== MINI_ID) return;

  const player = event.player;
  const held = event.itemStack ?? getHeldItem(player);
  if (!held) return;

  if (held.typeId === "minecraft:honeycomb") {
    let waxed = false;
    try {
      waxed = target.getProperty("filtrovna:is_waxed") === true;
    } catch {}
    if (waxed) {
      let owner;
      try {
        owner = target.getDynamicProperty("filtrovna:owner");
      } catch {}
      if (owner) {
        player.sendMessage({ translate: "filtrovna.msg.already_waxed" });
        return;
      }
      try {
        target.setDynamicProperty("filtrovna:owner", player.id);
        target.setDynamicProperty("filtrovna:owner_name", player.name);
      } catch (err) {
        logErr("waxOwner", err);
        return;
      }
      consumeHeldItem(player, held, 1);
      try {
        target.dimension.playSound("mob.copper_golem.spin", target.location, {
          volume: 1,
          pitch: 1,
        });
        target.dimension.spawnParticle("minecraft:wax_on", target.location);
      } catch {}
      player.sendMessage({ translate: "filtrovna.msg.waxed" });
      return;
    }
    try {
      target.setProperty("filtrovna:is_waxed", true);
      target.setDynamicProperty("filtrovna:owner", player.id);
      target.setDynamicProperty("filtrovna:owner_name", player.name);
    } catch (err) {
      logErr("wax", err);
      return;
    }
    consumeHeldItem(player, held, 1);
    try {
      target.dimension.playSound("mob.copper_golem.spin", target.location, {
        volume: 1,
        pitch: 1,
      });
      target.dimension.spawnParticle("minecraft:wax_on", target.location);
    } catch {}
    player.sendMessage({ translate: "filtrovna.msg.waxed" });
    return;
  }

  if (held.typeId.endsWith("_axe")) {
    let waxed = false;
    let level = "unoxidized";
    try {
      waxed = target.getProperty("filtrovna:is_waxed") === true;
      level = target.getProperty("filtrovna:oxidation_level") ?? "unoxidized";
    } catch {}
    const index = OXIDATION.indexOf(level);

    if (waxed) {
      try {
        target.setProperty("filtrovna:is_waxed", false);
      } catch (err) {
        logErr("unwax", err);
        return;
      }
      player.sendMessage({ translate: "filtrovna.msg.unwaxed" });
    } else if (index > 0) {
      const nextLevel = OXIDATION[index - 1];
      try {
        target.setProperty("filtrovna:oxidation_level", nextLevel);
      } catch (err) {
        logErr("scrape", err);
        return;
      }
      applyOxidation(target, nextLevel);
      player.sendMessage({ translate: "filtrovna.msg.scraped" });
    } else {
      player.sendMessage({ translate: "filtrovna.msg.already_clean" });
      return;
    }

    damageHeldItem(player, held, 1);
    try {
      target.dimension.playSound(
        "mob.copper_golem.chest_interaction.take_item",
        target.location,
        { volume: 1, pitch: 1 },
      );
      target.dimension.spawnParticle("minecraft:wax_off", target.location);
    } catch {}
  }
});

system.afterEvents.scriptEventReceive.subscribe(
  (event) => {
    const id = event.id;
    if (id !== "filtrovna:set" && id !== "filtrovna:clear" && id !== "filtrovna:debug") return;

    const args = event.message.trim().split(/\s+/).filter(Boolean);
    const player =
      event.sourceEntity?.typeId === "minecraft:player" ? event.sourceEntity : undefined;
    let block;
    let index = 0;

    if (args.length >= 5 && args.slice(0, 3).every((value) => /^-?\d+$/.test(value))) {
      const x = parseInt(args[0], 10);
      const y = parseInt(args[1], 10);
      const z = parseInt(args[2], 10);
      const dimension =
        player?.dimension ?? event.sourceEntity?.dimension ?? event.sourceBlock?.dimension;
      if (dimension) block = dimension.getBlock({ x, y, z });
      index = 3;
    }
    if (!block) block = resolveTargetBlock(event);
    if (!block || block.typeId !== FILTER_ID) {
      sendFeedback(player, { translate: "filtrovna.msg.no_target" });
      return;
    }

    const golem = ensureFilter(block, block.dimension, true);
    const filterChest = getFilterChest(block);
    const inputChest = getInputChest(block);
    const inputAbove = getInputAbove(block);
    const matchChest = getMatchChest(block);
    const neChest = getNeChest(block);
    const buffer = golem ? getContainer(golem) : undefined;

    if (id === "filtrovna:debug") {
      const rotation = golem?.getRotation?.();
      let direction = "?";
      try {
        direction = block.permutation.getState("minecraft:cardinal_direction") ?? "?";
      } catch {}
      const describe = (name, container) =>
        container ? `${name}=${countItems(container)}ks/${container.size}` : `${name}=chybí`;
      const ground = inputChest || inputAbove ? undefined : findGroundItem(block, block.dimension);
      const next = getNextFilter(block);
      sendFeedback(
        player,
        `§6Filtrovna debug§r\n` +
          `blok: ${block.x},${block.y},${block.z} směr=${direction}\n` +
          `${describe("filtr", filterChest)} ${describe("vlevo", inputChest)} ${describe("nahoře", inputAbove)}\n` +
          `${describe("buffer", buffer)} ${describe("match", matchChest)} ${describe("ne", neChest)}\n` +
          `další filtr: ${next ? "ano" : "ne"} | zem: ${ground ? "předmět" : "prázdno"}\n` +
          `golem: ${golem ? `${golem.id} rot=${rotation?.x ?? "?"}/${rotation?.y ?? "?"}` : "chybí"}\n` +
          `klíč: ${filterKeys.has(filterKey(block)) ? "ano" : "ne"} (celkem ${filterKeys.size})`,
      );
      return;
    }

    if (!filterChest) {
      sendFeedback(player, { translate: "filtrovna.msg.no_filter_chest" });
      return;
    }

    if (id === "filtrovna:clear") {
      const start = parseInt(args[index] ?? "", 10);
      const end = parseInt(args[index + 1] ?? "", 10);
      if (!validRange(start, end, filterChest.size)) {
        sendFeedback(player, { translate: "filtrovna.msg.bad_range" });
        return;
      }
      for (let i = start; i <= end; i++) filterChest.setItem(i, undefined);
      sendFeedback(player, {
        translate: "filtrovna.msg.cleared",
        with: [String(start), String(end)],
      });
      return;
    }

    const start = parseInt(args[index] ?? "", 10);
    const end = parseInt(args[index + 1] ?? "", 10);
    const rawItemId = args[index + 2];
    const amount = Math.max(
      1,
      Math.min(64, parseInt(args[index + 3] ?? "1", 10) || 1),
    );

    if (!validRange(start, end, filterChest.size) || !rawItemId) {
      sendFeedback(player, { translate: "filtrovna.msg.bad_range" });
      return;
    }

    if (rawItemId === "air" || rawItemId === "minecraft:air") {
      for (let i = start; i <= end; i++) filterChest.setItem(i, undefined);
      sendFeedback(player, {
        translate: "filtrovna.msg.cleared",
        with: [String(start), String(end)],
      });
      return;
    }

    const itemId = rawItemId.includes(":") ? rawItemId : `minecraft:${rawItemId}`;
    const itemType = ItemTypes.get(itemId);
    if (!itemType) {
      sendFeedback(player, { translate: "filtrovna.msg.bad_item", with: [rawItemId] });
      return;
    }

    for (let i = start; i <= end; i++) {
      filterChest.setItem(i, makeStack(itemType, amount));
    }
    sendFeedback(player, {
      translate: "filtrovna.msg.set",
      with: [String(start), String(end), itemId, String(amount)],
    });
  },
  { namespaces: ["filtrovna"] },
);

system.runInterval(() => {
  const now = system.currentTick;
  for (const key of [...filterKeys]) {
    if ((filterNext.get(key) ?? 0) > now) continue;
    const parsed = parseFilterKey(key);
    if (!parsed) {
      forgetFilter(key);
      saveFilterKeys();
      continue;
    }
    const target = getFilterBlock(parsed);
    if (!target || !target.block) continue;
    if (target.block.typeId !== FILTER_ID) {
      forgetFilter(key);
      saveFilterKeys();
      continue;
    }
    try {
      tickFilter(target.block, target.dimension);
    } catch (err) {
      logErr("filterTick", err);
    }
    const active =
      filterPending.has(key) || (filterCooldowns.get(key) ?? 0) > now;
    filterNext.set(key, now + (active ? 2 : 20));
  }
}, 1);

system.runInterval(() => {
  for (const dimensionId of DIMENSIONS) {
    let dimension;
    try {
      dimension = world.getDimension(dimensionId);
    } catch {
      continue;
    }
    for (const golem of safeGetEntities(dimension, { type: MINI_ID })) {
      try {
        tickMiniGolem(golem, dimension);
      } catch (err) {
        logErr("miniTick", err);
      }
    }
  }
}, 20);

system.runInterval(() => {
  try {
    cleanupWorld();
  } catch (err) {
    logErr("cleanup", err);
  }
}, 1200);
