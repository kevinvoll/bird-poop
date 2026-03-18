"use client";

import { useEffect, useRef, useState, useCallback } from "react";

// --- Constants ---
const CANVAS_WIDTH = 1000;
const CANVAS_HEIGHT = 650;
const BIRD_SIZE = 30;
const BIRD_SPEED = 4;
const POOP_SIZE = 10;
const POOP_SPEED = 4;
const GROUND_Y = 550;
const PERSON_HEIGHT = 70;
const HEAD_RADIUS = 16;
const MAX_PEOPLE = 5;
const RESPAWN_TIME = 3000;
const TREE_X = CANVAS_WIDTH - 120;
const TREE_TOP_Y = 120;
const NEST_Y = TREE_TOP_Y + 40;
const NEST_X = TREE_X + 10;
const MAX_AMMO = 5;
const RELOAD_TIME = 1500; // ms to fully reload at nest
const GAME_DURATION = 60; // seconds

const SHIRT_COLORS = ["#F44336", "#9C27B0", "#FF9800", "#009688", "#3F51B5"];

// Score zones — divided into thirds vertically (top of sky to ground)
const ZONE_TOP = 0;
const ZONE_THIRD = GROUND_Y / 3;       // ~183
const ZONE_TWO_THIRDS = (GROUND_Y * 2) / 3; // ~367
// Top third (0 - 183): 3 points
// Middle third (183 - 367): 2 points
// Bottom third (367 - 550): 1 point

function getPoopScore(birdY: number): number {
  if (birdY < ZONE_THIRD) return 3;
  if (birdY < ZONE_TWO_THIRDS) return 2;
  return 1;
}

// --- Types ---
interface Bird {
  x: number;
  y: number;
  vx: number;
  vy: number;
  facingLeft: boolean;
  isResting: boolean;
  ammo: number;
  reloadTimer: number;
  color: string;
  darkColor: string;
  darkerColor: string;
  score: number;
  label: string;
}

interface Poop {
  x: number;
  y: number;
  vy: number;
  active: boolean;
  splatted: boolean;
  splatTimer: number;
  owner: number; // 0 = player 1, 1 = player 2
  dropY: number; // y position when dropped, used for scoring
}

interface Person {
  x: number;
  y: number;
  pooped: boolean;
  meltProgress: number;
  dead: boolean;
  respawnTimer: number;
  walkDir: number;
  walkSpeed: number;
  shirtColor: string;
}

type GamePhase = "menu" | "playing" | "gameover";

export default function Game() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const birdsRef = useRef<Bird[]>([]);
  const poopsRef = useRef<Poop[]>([]);
  const peopleRef = useRef<Person[]>([]);
  const keysRef = useRef<Set<string>>(new Set());
  const [phase, setPhase] = useState<GamePhase>("menu");
  const phaseRef = useRef<GamePhase>("menu");
  const animFrameRef = useRef<number>(0);
  const lastTimeRef = useRef<number>(0);
  const gameTimerRef = useRef<number>(GAME_DURATION);
  const [displayTimer, setDisplayTimer] = useState(GAME_DURATION);
  const [finalScores, setFinalScores] = useState<[number, number]>([0, 0]);

  function createBirds(): Bird[] {
    return [
      {
        x: 200,
        y: 150,
        vx: 0,
        vy: 0,
        facingLeft: false,
        isResting: false,
        ammo: MAX_AMMO,
        reloadTimer: 0,
        color: "#2196F3",
        darkColor: "#1976D2",
        darkerColor: "#1565C0",
        score: 0,
        label: "P1",
      },
      {
        x: 400,
        y: 200,
        vx: 0,
        vy: 0,
        facingLeft: false,
        isResting: false,
        ammo: MAX_AMMO,
        reloadTimer: 0,
        color: "#E91E63",
        darkColor: "#C2185B",
        darkerColor: "#AD1457",
        score: 0,
        label: "P2",
      },
    ];
  }

  function createPerson(index: number): Person {
    const spacing = (TREE_X - 100) / MAX_PEOPLE;
    return {
      x: 60 + index * spacing + Math.random() * 40,
      y: GROUND_Y,
      pooped: false,
      meltProgress: 0,
      dead: false,
      respawnTimer: 0,
      walkDir: Math.random() > 0.5 ? 1 : -1,
      walkSpeed: 0.3 + Math.random() * 0.5,
      shirtColor: SHIRT_COLORS[index % SHIRT_COLORS.length],
    };
  }

  const initPeople = useCallback(() => {
    const people: Person[] = [];
    for (let i = 0; i < MAX_PEOPLE; i++) {
      people.push(createPerson(i));
    }
    peopleRef.current = people;
  }, []);

  // --- Drawing functions ---
  function drawSky(ctx: CanvasRenderingContext2D) {
    const grad = ctx.createLinearGradient(0, 0, 0, CANVAS_HEIGHT);
    grad.addColorStop(0, "#4FC3F7");
    grad.addColorStop(0.6, "#87CEEB");
    grad.addColorStop(1, "#B3E5FC");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    drawCloud(ctx, 100, 60, 60);
    drawCloud(ctx, 350, 40, 45);
    drawCloud(ctx, 600, 80, 50);
    drawCloud(ctx, 200, 110, 35);
    drawCloud(ctx, 750, 55, 40);
  }

  function drawCloud(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
    ctx.fillStyle = "rgba(255, 255, 255, 0.8)";
    ctx.beginPath();
    ctx.arc(x, y, size * 0.5, 0, Math.PI * 2);
    ctx.arc(x + size * 0.4, y - size * 0.15, size * 0.4, 0, Math.PI * 2);
    ctx.arc(x + size * 0.8, y, size * 0.45, 0, Math.PI * 2);
    ctx.arc(x + size * 0.4, y + size * 0.1, size * 0.35, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawGround(ctx: CanvasRenderingContext2D) {
    const grad = ctx.createLinearGradient(0, GROUND_Y, 0, CANVAS_HEIGHT);
    grad.addColorStop(0, "#4CAF50");
    grad.addColorStop(1, "#388E3C");
    ctx.fillStyle = grad;
    ctx.fillRect(0, GROUND_Y, CANVAS_WIDTH, CANVAS_HEIGHT - GROUND_Y);

    ctx.strokeStyle = "#66BB6A";
    ctx.lineWidth = 2;
    for (let i = 0; i < CANVAS_WIDTH; i += 15) {
      ctx.beginPath();
      ctx.moveTo(i, GROUND_Y);
      ctx.lineTo(i - 3, GROUND_Y - 8);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(i + 5, GROUND_Y);
      ctx.lineTo(i + 8, GROUND_Y - 6);
      ctx.stroke();
    }
  }

  function drawTree(ctx: CanvasRenderingContext2D) {
    ctx.fillStyle = "#795548";
    ctx.fillRect(TREE_X + 15, TREE_TOP_Y + 60, 30, GROUND_Y - TREE_TOP_Y - 60);

    ctx.strokeStyle = "#795548";
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(TREE_X + 30, TREE_TOP_Y + 100);
    ctx.lineTo(TREE_X - 20, TREE_TOP_Y + 70);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(TREE_X + 30, TREE_TOP_Y + 80);
    ctx.lineTo(TREE_X + 70, TREE_TOP_Y + 50);
    ctx.stroke();

    ctx.fillStyle = "#2E7D32";
    ctx.beginPath();
    ctx.arc(TREE_X + 30, TREE_TOP_Y + 20, 50, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#388E3C";
    ctx.beginPath();
    ctx.arc(TREE_X, TREE_TOP_Y + 40, 35, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(TREE_X + 60, TREE_TOP_Y + 35, 38, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#43A047";
    ctx.beginPath();
    ctx.arc(TREE_X + 30, TREE_TOP_Y - 10, 40, 0, Math.PI * 2);
    ctx.fill();

    // Nest
    ctx.fillStyle = "#8D6E63";
    ctx.beginPath();
    ctx.ellipse(NEST_X + 15, NEST_Y + 5, 22, 10, 0, 0, Math.PI);
    ctx.fill();
    ctx.strokeStyle = "#6D4C41";
    ctx.lineWidth = 2;
    for (let i = -15; i < 30; i += 6) {
      ctx.beginPath();
      ctx.moveTo(NEST_X + i, NEST_Y + 5);
      ctx.lineTo(NEST_X + i + 5, NEST_Y - 3);
      ctx.stroke();
    }

    drawBabyBird(ctx, NEST_X + 5, NEST_Y - 5);
    drawBabyBird(ctx, NEST_X + 20, NEST_Y - 3);
    drawBabyBird(ctx, NEST_X + 12, NEST_Y - 8);
  }

  function drawBabyBird(ctx: CanvasRenderingContext2D, x: number, y: number) {
    ctx.fillStyle = "#FFEB3B";
    ctx.beginPath();
    ctx.arc(x, y, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#FF9800";
    ctx.beginPath();
    ctx.moveTo(x, y - 3);
    ctx.lineTo(x + 5, y - 8);
    ctx.lineTo(x + 2, y - 2);
    ctx.fill();
    ctx.fillStyle = "#000";
    ctx.beginPath();
    ctx.arc(x - 1, y - 2, 1.5, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawBird(ctx: CanvasRenderingContext2D, bird: Bird, time: number) {
    ctx.save();
    ctx.translate(bird.x, bird.y);
    if (bird.facingLeft) ctx.scale(-1, 1);

    const wingFlap = bird.isResting ? 0 : Math.sin(time * 0.008) * 20;

    // Body
    ctx.fillStyle = bird.color;
    ctx.beginPath();
    ctx.ellipse(0, 0, BIRD_SIZE * 0.6, BIRD_SIZE * 0.4, 0, 0, Math.PI * 2);
    ctx.fill();

    // Wing
    ctx.fillStyle = bird.darkColor;
    ctx.beginPath();
    ctx.ellipse(-5, -5 + wingFlap * 0.3, BIRD_SIZE * 0.4, BIRD_SIZE * 0.25, (-wingFlap * Math.PI) / 180, 0, Math.PI * 2);
    ctx.fill();

    // Head
    ctx.fillStyle = bird.color;
    ctx.beginPath();
    ctx.arc(BIRD_SIZE * 0.4, -BIRD_SIZE * 0.2, BIRD_SIZE * 0.3, 0, Math.PI * 2);
    ctx.fill();

    // Eye
    ctx.fillStyle = "#FFF";
    ctx.beginPath();
    ctx.arc(BIRD_SIZE * 0.5, -BIRD_SIZE * 0.3, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#000";
    ctx.beginPath();
    ctx.arc(BIRD_SIZE * 0.52, -BIRD_SIZE * 0.3, 2, 0, Math.PI * 2);
    ctx.fill();

    // Beak
    ctx.fillStyle = "#FF9800";
    ctx.beginPath();
    ctx.moveTo(BIRD_SIZE * 0.65, -BIRD_SIZE * 0.2);
    ctx.lineTo(BIRD_SIZE * 0.9, -BIRD_SIZE * 0.15);
    ctx.lineTo(BIRD_SIZE * 0.65, -BIRD_SIZE * 0.05);
    ctx.fill();

    // Tail
    ctx.fillStyle = bird.darkerColor;
    ctx.beginPath();
    ctx.moveTo(-BIRD_SIZE * 0.5, -5);
    ctx.lineTo(-BIRD_SIZE * 0.9, -15);
    ctx.lineTo(-BIRD_SIZE * 0.85, 0);
    ctx.lineTo(-BIRD_SIZE * 0.5, 5);
    ctx.fill();

    ctx.restore();

    // Player label above bird
    ctx.fillStyle = bird.color;
    ctx.font = "bold 12px Arial";
    ctx.textAlign = "center";
    ctx.fillText(bird.label, bird.x, bird.y - BIRD_SIZE);

    // Ammo dots below bird
    for (let i = 0; i < MAX_AMMO; i++) {
      ctx.fillStyle = i < bird.ammo ? "#FFFFFF" : "rgba(0,0,0,0.15)";
      ctx.beginPath();
      ctx.arc(bird.x - (MAX_AMMO * 4) + i * 8 + 4, bird.y + BIRD_SIZE * 0.6, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawPerson(ctx: CanvasRenderingContext2D, person: Person) {
    if (person.dead) return;

    ctx.save();
    const melt = person.meltProgress;

    if (melt > 0) {
      ctx.beginPath();
      ctx.rect(
        person.x - 40,
        person.y - PERSON_HEIGHT - HEAD_RADIUS * 2 + melt * (PERSON_HEIGHT + HEAD_RADIUS * 2),
        80,
        PERSON_HEIGHT + HEAD_RADIUS * 2
      );
      ctx.clip();
    }

    const bodyX = person.x;
    const headY = person.y - PERSON_HEIGHT - HEAD_RADIUS;

    // Legs
    ctx.strokeStyle = "#1565C0";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(bodyX, person.y - 25);
    ctx.lineTo(bodyX - 10, person.y);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(bodyX, person.y - 25);
    ctx.lineTo(bodyX + 10, person.y);
    ctx.stroke();

    // Body (shirt)
    ctx.fillStyle = person.shirtColor;
    ctx.fillRect(bodyX - 12, person.y - PERSON_HEIGHT + 10, 24, 40);

    // Arms
    ctx.strokeStyle = "#FFCCBC";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(bodyX - 12, person.y - PERSON_HEIGHT + 20);
    ctx.lineTo(bodyX - 22, person.y - PERSON_HEIGHT + 45);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(bodyX + 12, person.y - PERSON_HEIGHT + 20);
    ctx.lineTo(bodyX + 22, person.y - PERSON_HEIGHT + 45);
    ctx.stroke();

    // Neck
    ctx.fillStyle = "#FFCCBC";
    ctx.fillRect(bodyX - 5, person.y - PERSON_HEIGHT + 2, 10, 14);

    // Head (bald!)
    ctx.fillStyle = "#FFCCBC";
    ctx.beginPath();
    ctx.arc(bodyX, headY, HEAD_RADIUS, 0, Math.PI * 2);
    ctx.fill();

    // Shiny bald spot
    ctx.fillStyle = "rgba(255, 255, 255, 0.3)";
    ctx.beginPath();
    ctx.arc(bodyX - 3, headY - 6, 7, 0, Math.PI * 2);
    ctx.fill();

    // Eyes
    ctx.fillStyle = "#000";
    ctx.beginPath();
    ctx.arc(bodyX - 5, headY - 2, 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(bodyX + 5, headY - 2, 2, 0, Math.PI * 2);
    ctx.fill();

    if (person.pooped) {
      // Disgusted face
      ctx.strokeStyle = "#000";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(bodyX, headY + 6, 5, Math.PI * 0.1, Math.PI * 0.9);
      ctx.stroke();

      // Poop on head
      ctx.fillStyle = "#E0E0E0";
      ctx.beginPath();
      ctx.arc(bodyX, headY - HEAD_RADIUS + 3, 8, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = "#FFFFFF";
      ctx.beginPath();
      ctx.arc(bodyX, headY - HEAD_RADIUS + 1, 5, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = "#F5F5F5";
      ctx.beginPath();
      ctx.arc(bodyX, headY - HEAD_RADIUS - 1, 3, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Happy mouth
      ctx.strokeStyle = "#000";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(bodyX, headY + 3, 5, 0, Math.PI);
      ctx.stroke();
    }

    if (melt > 0.3) {
      ctx.fillStyle = "rgba(255, 204, 188, 0.5)";
      ctx.beginPath();
      ctx.ellipse(bodyX, person.y, 20 + melt * 15, 5, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  function drawPoop(ctx: CanvasRenderingContext2D, poop: Poop) {
    if (!poop.active && !poop.splatted) return;

    if (poop.splatted) {
      ctx.fillStyle = "rgba(230, 230, 230, " + (1 - poop.splatTimer) + ")";
      ctx.beginPath();
      ctx.ellipse(poop.x, poop.y, 8, 3, 0, 0, Math.PI * 2);
      ctx.fill();
      return;
    }

    ctx.fillStyle = "#FFFFFF";
    ctx.beginPath();
    ctx.arc(poop.x, poop.y, POOP_SIZE * 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#E0E0E0";
    ctx.beginPath();
    ctx.arc(poop.x, poop.y - 3, POOP_SIZE * 0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#F5F5F5";
    ctx.beginPath();
    ctx.arc(poop.x, poop.y - 5, POOP_SIZE * 0.2, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawZoneTicks(ctx: CanvasRenderingContext2D) {
    // Small ticks on left edge showing zone boundaries
    ctx.strokeStyle = "rgba(255,255,255,0.5)";
    ctx.lineWidth = 1;

    // Top zone line (between 3pt and 2pt)
    ctx.beginPath();
    ctx.moveTo(0, ZONE_THIRD);
    ctx.lineTo(25, ZONE_THIRD);
    ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,0.6)";
    ctx.font = "bold 10px Arial";
    ctx.textAlign = "left";
    ctx.fillText("3pt", 3, ZONE_THIRD - 4);

    // Middle zone line (between 2pt and 1pt)
    ctx.beginPath();
    ctx.moveTo(0, ZONE_TWO_THIRDS);
    ctx.lineTo(25, ZONE_TWO_THIRDS);
    ctx.stroke();
    ctx.fillText("2pt", 3, ZONE_TWO_THIRDS - 4);

    // Label for bottom zone
    ctx.fillText("1pt", 3, ZONE_TWO_THIRDS + 12);
  }

  function drawHUD(ctx: CanvasRenderingContext2D) {
    const birds = birdsRef.current;
    const timeLeft = Math.max(0, Math.ceil(gameTimerRef.current));

    // Timer (center top)
    ctx.fillStyle = "rgba(0,0,0,0.6)";
    ctx.fillRect(CANVAS_WIDTH / 2 - 50, 8, 100, 40);
    ctx.fillStyle = timeLeft <= 10 ? "#FF5252" : "#FFF";
    ctx.font = "bold 28px Arial";
    ctx.textAlign = "center";
    ctx.fillText(timeLeft + "s", CANVAS_WIDTH / 2, 38);

    // P1 score (left)
    ctx.fillStyle = "rgba(33, 150, 243, 0.7)";
    ctx.fillRect(10, 8, 140, 40);
    ctx.fillStyle = "#FFF";
    ctx.font = "bold 20px Arial";
    ctx.textAlign = "left";
    ctx.fillText("P1: " + birds[0].score, 20, 35);
    // P1 ammo
    ctx.font = "12px Arial";
    ctx.fillText("Ammo: " + birds[0].ammo + "/" + MAX_AMMO, 80, 35);

    // P2 score (right)
    ctx.fillStyle = "rgba(233, 30, 99, 0.7)";
    ctx.fillRect(CANVAS_WIDTH - 150, 8, 140, 40);
    ctx.fillStyle = "#FFF";
    ctx.font = "bold 20px Arial";
    ctx.textAlign = "right";
    ctx.fillText("P2: " + birds[1].score, CANVAS_WIDTH - 20, 35);
    // P2 ammo
    ctx.font = "12px Arial";
    ctx.textAlign = "right";
    ctx.fillText("Ammo: " + birds[1].ammo + "/" + MAX_AMMO, CANVAS_WIDTH - 60, 35);

    // Controls hint
    ctx.fillStyle = "rgba(0,0,0,0.3)";
    ctx.fillRect(10, CANVAS_HEIGHT - 30, CANVAS_WIDTH - 20, 22);
    ctx.fillStyle = "#FFF";
    ctx.font = "13px Arial";
    ctx.textAlign = "center";
    ctx.fillText(
      "P1: WASD + Left Shift to poop   |   P2: Arrow Keys + Right Shift to poop   |   Nest to reload!",
      CANVAS_WIDTH / 2,
      CANVAS_HEIGHT - 14
    );
  }

  // --- Game loop ---
  const gameLoop = useCallback(
    (time: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const dt = lastTimeRef.current ? (time - lastTimeRef.current) / 16.67 : 1;
      lastTimeRef.current = time;

      const birds = birdsRef.current;
      const keys = keysRef.current;

      // --- Update timer ---
      if (phaseRef.current === "playing") {
        gameTimerRef.current -= (dt * 16.67) / 1000;
        const rounded = Math.max(0, Math.ceil(gameTimerRef.current));
        setDisplayTimer(rounded);

        if (gameTimerRef.current <= 0) {
          phaseRef.current = "gameover";
          setFinalScores([birds[0].score, birds[1].score]);
          setPhase("gameover");
          return;
        }
      }

      // --- Update bird 1 (WASD) ---
      const b1 = birds[0];
      b1.vx = 0;
      b1.vy = 0;
      if (keys.has("KeyA")) { b1.vx = -BIRD_SPEED; b1.facingLeft = true; }
      if (keys.has("KeyD")) { b1.vx = BIRD_SPEED; b1.facingLeft = false; }
      if (keys.has("KeyW")) b1.vy = -BIRD_SPEED;
      if (keys.has("KeyS")) b1.vy = BIRD_SPEED;

      // --- Update bird 2 (Arrow keys) ---
      const b2 = birds[1];
      b2.vx = 0;
      b2.vy = 0;
      if (keys.has("ArrowLeft")) { b2.vx = -BIRD_SPEED; b2.facingLeft = true; }
      if (keys.has("ArrowRight")) { b2.vx = BIRD_SPEED; b2.facingLeft = false; }
      if (keys.has("ArrowUp")) b2.vy = -BIRD_SPEED;
      if (keys.has("ArrowDown")) b2.vy = BIRD_SPEED;

      // Update both birds
      for (const bird of birds) {
        bird.x += bird.vx * dt;
        bird.y += bird.vy * dt;
        bird.x = Math.max(BIRD_SIZE, Math.min(CANVAS_WIDTH - BIRD_SIZE, bird.x));
        bird.y = Math.max(BIRD_SIZE, Math.min(GROUND_Y - BIRD_SIZE, bird.y));

        // Check if resting on nest
        const distToNest = Math.hypot(bird.x - (NEST_X + 15), bird.y - NEST_Y);
        bird.isResting = distToNest < 30 && bird.vx === 0 && bird.vy === 0;

        // Reload ammo at nest
        if (bird.isResting && bird.ammo < MAX_AMMO) {
          bird.reloadTimer += 16.67 * dt;
          if (bird.reloadTimer >= RELOAD_TIME / MAX_AMMO) {
            bird.ammo++;
            bird.reloadTimer = 0;
          }
        } else if (!bird.isResting) {
          bird.reloadTimer = 0;
        }
      }

      // --- Update poops ---
      poopsRef.current.forEach((poop) => {
        if (poop.active) {
          poop.y += poop.vy * dt;

          peopleRef.current.forEach((person) => {
            if (person.pooped || person.dead) return;
            const headY = person.y - PERSON_HEIGHT - HEAD_RADIUS;
            const dist = Math.hypot(poop.x - person.x, poop.y - headY);
            if (dist < HEAD_RADIUS + POOP_SIZE * 0.5) {
              poop.active = false;
              person.pooped = true;
              birds[poop.owner].score += getPoopScore(poop.dropY);
            }
          });

          if (poop.y >= GROUND_Y) {
            poop.active = false;
            poop.splatted = true;
            poop.y = GROUND_Y;
          }
        }

        if (poop.splatted) {
          poop.splatTimer += 0.01 * dt;
          if (poop.splatTimer >= 1) {
            poop.splatted = false;
          }
        }
      });

      poopsRef.current = poopsRef.current.filter((p) => p.active || p.splatted);

      // --- Update people ---
      peopleRef.current.forEach((person) => {
        if (person.dead) {
          person.respawnTimer -= 16.67 * dt;
          if (person.respawnTimer <= 0) {
            person.x = 60 + Math.random() * (TREE_X - 160);
            person.pooped = false;
            person.meltProgress = 0;
            person.dead = false;
            person.walkDir = Math.random() > 0.5 ? 1 : -1;
            person.walkSpeed = 0.3 + Math.random() * 0.5;
          }
          return;
        }

        if (person.pooped) {
          person.meltProgress += 0.008 * dt;
          if (person.meltProgress >= 1) {
            person.dead = true;
            person.respawnTimer = RESPAWN_TIME;
          }
        } else {
          person.x += person.walkDir * person.walkSpeed * dt;
          if (person.x < 40 || person.x > TREE_X - 60) {
            person.walkDir *= -1;
          }
        }
      });

      // --- Draw everything ---
      drawSky(ctx);
      drawGround(ctx);
      drawZoneTicks(ctx);
      drawTree(ctx);
      peopleRef.current.forEach((person) => drawPerson(ctx, person));
      poopsRef.current.forEach((poop) => drawPoop(ctx, poop));
      for (const bird of birds) {
        drawBird(ctx, bird, time);
      }
      drawHUD(ctx);

      animFrameRef.current = requestAnimationFrame(gameLoop);
    },
    []
  );

  const startGame = useCallback(() => {
    birdsRef.current = createBirds();
    poopsRef.current = [];
    initPeople();
    gameTimerRef.current = GAME_DURATION;
    setDisplayTimer(GAME_DURATION);
    lastTimeRef.current = 0;
    phaseRef.current = "playing";
    setPhase("playing");
  }, [initPeople]);

  // Start the game loop once the canvas is mounted
  useEffect(() => {
    if (phase !== "playing") return;
    animFrameRef.current = requestAnimationFrame(gameLoop);
    return () => cancelAnimationFrame(animFrameRef.current);
  }, [phase, gameLoop]);

  // --- Input handling ---
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      keysRef.current.add(e.code);

      if (phaseRef.current !== "playing") return;

      // P1 poop (Left Shift)
      if (e.code === "ShiftLeft") {
        const bird = birdsRef.current[0];
        if (bird.ammo > 0) {
          bird.ammo--;
          poopsRef.current.push({
            x: bird.x,
            y: bird.y + BIRD_SIZE * 0.3,
            vy: POOP_SPEED,
            active: true,
            splatted: false,
            splatTimer: 0,
            owner: 0,
            dropY: bird.y,
          });
        }
      }

      // P2 poop (Right Shift)
      if (e.code === "ShiftRight") {
        const bird = birdsRef.current[1];
        if (bird.ammo > 0) {
          bird.ammo--;
          poopsRef.current.push({
            x: bird.x,
            y: bird.y + BIRD_SIZE * 0.3,
            vy: POOP_SPEED,
            active: true,
            splatted: false,
            splatTimer: 0,
            dropY: bird.y,
            owner: 1,
          });
        }
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };

    // Clear all keys when window loses focus to prevent stuck keys
    const handleBlur = () => {
      keysRef.current.clear();
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", handleBlur);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", handleBlur);
    };
  }, []);

  return (
    <div className="flex flex-col items-center justify-center min-h-screen">
      {phase === "menu" && (
        <div className="flex flex-col items-center gap-6">
          <h1 className="text-5xl font-bold text-white drop-shadow-lg">
            Bird Poop
          </h1>
          <p className="text-xl text-white/90 drop-shadow">
            2 Player — Poop on bald heads!
          </p>
          <button
            onClick={startGame}
            className="px-8 py-4 bg-white text-blue-600 font-bold text-2xl rounded-full shadow-lg hover:scale-105 transition-transform cursor-pointer"
          >
            Start Game
          </button>
          <div className="flex gap-12 mt-4">
            <div className="text-center">
              <p className="text-lg font-bold" style={{ color: "#2196F3" }}>Player 1</p>
              <p className="text-white/80">WASD = Fly</p>
              <p className="text-white/80">Left Shift = Poop</p>
            </div>
            <div className="text-center">
              <p className="text-lg font-bold" style={{ color: "#E91E63" }}>Player 2</p>
              <p className="text-white/80">Arrow Keys = Fly</p>
              <p className="text-white/80">Right Shift = Poop</p>
            </div>
          </div>
          <p className="text-white/60 mt-2">Land on the tree nest to reload ammo!</p>
          <p className="text-white/60">60 seconds — most hits wins!</p>
        </div>
      )}

      {phase === "playing" && (
        <canvas
          ref={canvasRef}
          width={CANVAS_WIDTH}
          height={CANVAS_HEIGHT}
          className="rounded-lg shadow-2xl border-4 border-white/30"
          tabIndex={0}
        />
      )}

      {phase === "gameover" && (
        <div className="flex flex-col items-center gap-6">
          <h1 className="text-5xl font-bold text-white drop-shadow-lg">
            Game Over!
          </h1>
          <div className="flex gap-12">
            <div className="text-center">
              <p className="text-2xl font-bold" style={{ color: "#2196F3" }}>Player 1</p>
              <p className="text-4xl font-bold text-white">{finalScores[0]}</p>
            </div>
            <div className="text-center">
              <p className="text-2xl font-bold" style={{ color: "#E91E63" }}>Player 2</p>
              <p className="text-4xl font-bold text-white">{finalScores[1]}</p>
            </div>
          </div>
          <p className="text-3xl font-bold text-yellow-300 drop-shadow">
            {finalScores[0] > finalScores[1]
              ? "Player 1 Wins!"
              : finalScores[1] > finalScores[0]
              ? "Player 2 Wins!"
              : "It's a Tie!"}
          </p>
          <button
            onClick={startGame}
            className="px-8 py-4 bg-white text-blue-600 font-bold text-2xl rounded-full shadow-lg hover:scale-105 transition-transform cursor-pointer"
          >
            Play Again
          </button>
        </div>
      )}
    </div>
  );
}
