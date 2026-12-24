//! Last Drop Engine: fixed experiments, rigid bodies in Rapier and water in Salva. One JSON object in on stdin, one out on stdout.
//! In:  {"template": "square-wheel/1", "params": {"corner_mm": 5}}
//! Out: {"engine": "Rapier 0.36.1", "step_ms": 0.5, "values": [...], "frame_ms": 25, "frames": [[x, y, turn], ...]}
//!      One value per case. The frames are the motion behind one of those values: mm, mm and radians
//!      for a wheel, or the water's height in mm at even steps along a compartment.
//!
//! Every run is a fixed number of fixed steps, so it always ends and always gives the same answer.
//! Lengths are in centimetres in this file: Rapier is tuned for objects about one unit across.
mod water;

use rapier3d::prelude::*;
use serde_json::{Value, json};
use std::{env, f32::consts::PI, io, process::exit, thread};

const G: f32 = 981.0;
// Sides, cm. Rapier loses the flats of a rounded box when they are under about 8 mm, so the smallest wheel keeps 12 mm.
const WHEELS: [f32; 3] = [4.0, 5.0, 6.0];
const SPEEDS: [f32; 3] = [100.0, 150.0, 200.0]; // cm/s
const FRICTIONS: [f32; 3] = [0.35, 0.5, 0.65];
const BUMP: f32 = 1.0; // height, cm
const TYRE: f32 = 1.5; // radius, cm
const VIEW: f32 = 40.0; // the bump's motion is kept for this far along the road, cm

/// A reading and the motion it was taken from.
type Run = (f32, Vec<[f64; 3]>);

/// Where a body is: mm, mm and radians about the axle, rounded to keep the answer small.
fn frame(b: &RigidBody) -> [f64; 3] {
    let (at, r) = (b.translation(), b.rotation());
    let round = |v: f32, places: f64| (f64::from(v) * places).round() / places;
    [round(at.x * 10.0, 100.0), round(at.y * 10.0, 100.0), round(2.0 * r.z.atan2(r.w), 1000.0)]
}

fn world(step: f32) -> PhysicsWorld {
    let mut w = PhysicsWorld::default();
    w.gravity = Vector::new(0.0, -G, 0.0);
    w.integration_parameters.dt = step;
    w.integration_parameters.normalized_allowed_linear_error = 0.0005;
    w
}

fn floor(w: &mut PhysicsWorld, friction: f32) {
    let slab = ColliderBuilder::cuboid(500.0, 5.0, 50.0).friction(friction).translation(Vector::new(0.0, -5.0, 0.0));
    w.insert_collider(slab, None);
}

/// Axle travel, in mm, of a square wheel turned slowly and steadily along a flat track without slipping.
fn square_wheel(side: f32, corner: f32, step: f32, every: f32) -> Run {
    const TURN: f32 = 2.0; // radians a second: slow enough that the wheel never leaves the track
    let mut w = world(step);
    floor(&mut w, 1.0);
    let half = side / 2.0;
    let shape = if corner > 0.0 {
        ColliderBuilder::round_cuboid(half - corner, half - corner, 1.0, corner)
    } else {
        ColliderBuilder::cuboid(half, half, 1.0)
    };
    let body = RigidBodyBuilder::dynamic().translation(Vector::new(0.0, half, 0.0)).can_sleep(false)
        .enabled_translations(true, true, false);
    let (wheel, _) = w.insert(body, shape.friction(1.0));
    // A motor on an axle turns it. Limiting the wheel itself to one axis of rotation makes Rapier lose the grip on the track.
    let axle = w.insert_body(RigidBodyBuilder::dynamic().translation(Vector::new(0.0, half, 0.0)).can_sleep(false)
        .additional_mass(1.0).enabled_translations(true, true, false).lock_rotations());
    w.insert_impulse_joint(axle, wheel, RevoluteJointBuilder::new(Vector::Z).motor_velocity(-TURN, 1e6));
    let turn = (2.0 * PI / TURN / step) as usize;
    let (mut low, mut high, mut frames, gap) = (f32::MAX, f32::MIN, vec![], (every / step).round() as usize);
    for n in 0..2 * turn {
        w.step();
        if n >= turn {
            let y = w.bodies[wheel].translation().y;
            (low, high) = (low.min(y), high.max(y));
            if (n - turn).is_multiple_of(gap) {
                frames.push(frame(&w.bodies[wheel]));
            }
        }
    }
    ((high - low) * 10.0, frames)
}

/// Highest rise, in mm, of a light free-rolling wheel under a car body crossing a smooth hump at speed.
fn speed_bump(speed: f32, width: f32, step: f32, every: f32) -> Run {
    let mut w = world(step);
    let (start, end, cell) = (-10.0, width + 100.0, 0.05);
    let count = ((end - start) / cell) as u32;
    let (mut points, mut faces) = (vec![], vec![]);
    for i in 0..=count {
        let x = start + i as f32 * cell;
        let y = if x > 0.0 && x < width { BUMP / 2.0 * (1.0 - (2.0 * PI * x / width).cos()) } else { 0.0 };
        points.extend([Vector::new(x, y, -5.0), Vector::new(x, y, 5.0)]);
        if i < count {
            let a = 2 * i;
            faces.extend([[a, a + 1, a + 2], [a + 1, a + 3, a + 2]]);
        }
    }
    let road = ColliderBuilder::trimesh_with_flags(points, faces, TriMeshFlags::FIX_INTERNAL_EDGES).expect("a fixed road");
    w.insert_collider(road.friction(0.0).friction_combine_rule(CoefficientCombineRule::Min), None);
    let body = RigidBodyBuilder::dynamic().translation(Vector::new(-5.0, TYRE, 0.0)).can_sleep(false)
        .linvel(Vector::new(speed, 0.0, 0.0)).enabled_translations(true, true, false).lock_rotations();
    let (wheel, _) = w.insert(body, ColliderBuilder::ball(TYRE).friction(0.0));
    let (mut high, mut frames, gap) = (0.0f32, vec![], (every / step).round() as usize);
    for n in 0..((width + 60.0) / speed / step) as usize {
        w.step();
        let b = &w.bodies[wheel];
        high = high.max(b.translation().y - TYRE);
        if n.is_multiple_of(gap) && b.translation().x < VIEW {
            frames.push(frame(b));
        }
    }
    (high * 10.0, frames)
}

/// Slope, in degrees, at which a solid cylinder standing on it first moves. The slope steepens by one degree a second.
fn cup_tilt(friction: f32, radius: f32, step: f32) -> f32 {
    let mut w = world(step);
    floor(&mut w, friction);
    let body = RigidBodyBuilder::dynamic().translation(Vector::new(0.0, 7.5, 0.0)).can_sleep(false);
    let (cup, _) = w.insert(body, ColliderBuilder::cylinder(7.5, radius).friction(friction));
    let steps = (45.0 / step) as usize;
    for n in 0..steps {
        let slope = n as f32 * step; // degrees
        let (s, c) = slope.to_radians().sin_cos();
        w.gravity = Vector::new(G * s, -G * c, 0.0);
        w.step();
        let b = &w.bodies[cup];
        if slope > 1.0 && (b.linvel().length() > 0.5 || b.angvel().length() > 0.05) {
            return slope;
        }
    }
    45.0
}

/// The tank with full-height dividers, braked three ways side by side. The motion kept is the hardest stop's.
fn tanker(job: &Value) -> Result<Value, String> {
    let dividers = job["params"]["dividers"].as_f64().filter(|v| (0.0..=4.0).contains(v) && v.fract() == 0.0)
        .ok_or("dividers must be a whole number from 0 to 4")? as usize;
    let mut all = thread::scope(|s| {
        let runs = water::BRAKES.map(|brake| s.spawn(move || water::tank(dividers, brake)));
        runs.map(|r| r.join().map_err(|_| "The simulation broke down".to_string())).into_iter().collect::<Result<Vec<_>, _>>()
    })?;
    if all.iter().any(|r| !r.0.is_finite()) {
        return Err("The simulation broke down".into());
    }
    let values: Vec<f32> = all.iter().map(|r| r.0).collect();
    Ok(json!({"engine": "Salva 0.11.0", "step_ms": 1.0, "values": values, "frame_ms": 25.0, "frames": all.remove(2).1}))
}

fn run(job: &Value) -> Result<Value, String> {
    if job["template"] == "tanker/1" {
        return tanker(job);
    }
    // The registry has already checked the bounds. These are here so that nothing can ask for an endless or broken run.
    let input = |name: &str, low: f64, high: f64| {
        let v = job["params"][name].as_f64().filter(|v| (low..=high).contains(v));
        v.map(|v| v as f32 / 10.0).ok_or(format!("{name} must be a number from {low} to {high}"))
    };
    // The motion kept is the 50 mm wheel's, and the bump's at 2 m/s.
    let (step, every, shown, all): (f32, f32, usize, Vec<Run>) = match job["template"].as_str() {
        Some("square-wheel/1") => {
            let corner = input("corner_mm", 0.0, 14.0)?;
            (0.0005, 0.025, 1, WHEELS.iter().map(|&side| square_wheel(side, corner, 0.0005, 0.025)).collect())
        }
        Some("speed-bump/1") => {
            let width = input("width_mm", 120.0, 300.0)?;
            (0.0002, 0.002, 2, SPEEDS.iter().map(|&speed| speed_bump(speed, width, 0.0002, 0.002)).collect())
        }
        Some("cup-tilt/1") => {
            let radius = input("radius_mm", 20.0, 50.0)?;
            (0.001, 0.0, 0, FRICTIONS.iter().map(|&mu| (cup_tilt(mu, radius, 0.001), vec![])).collect())
        }
        _ => return Err("That model is not in this engine".into()),
    };
    let values: Vec<f32> = all.iter().map(|r| r.0).collect();
    if values.iter().any(|v| !v.is_finite()) {
        return Err("The simulation broke down".into());
    }
    Ok(json!({"engine": "Rapier 0.36.1", "step_ms": (step * 1e4).round() / 10.0, "values": values,
             "frame_ms": (every * 1e4).round() / 10.0, "frames": all[shown].1}))
}

fn main() {
    if env::args().len() > 1 {
        eprintln!("Send one JSON object on stdin, for example {{\"template\": \"square-wheel/1\", \"params\": {{\"corner_mm\": 5}}}}");
        exit(2);
    }
    let answer = io::read_to_string(io::stdin()).map_err(|e| e.to_string())
        .and_then(|text| serde_json::from_str(&text).map_err(|e| e.to_string())).and_then(|job| run(&job));
    match answer {
        Ok(out) => println!("{out}"),
        Err(problem) => {
            eprintln!("{problem}");
            exit(1);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn close(got: f32, known: f32, allowed: f32) {
        assert!((got - known).abs() <= allowed, "got {got}, known answer {known}, allowed {allowed}");
    }

    #[test]
    fn a_square_wheel_lifts_its_axle_by_the_geometric_amount() {
        for side in WHEELS {
            for corner in (0..=14).map(|mm| mm as f32 / 10.0) {
                let known = (side / 2.0 - corner) * (2f32.sqrt() - 1.0) * 10.0;
                close(square_wheel(side, corner, 0.0005, 0.025).0, known, f32::max(0.2, 0.02 * known));
            }
        }
    }

    #[test]
    fn a_square_wheel_rolls_without_slipping() {
        for corner in (0..=14).map(|mm| mm as f32 / 10.0) {
            let (_, frames) = square_wheel(5.0, corner, 0.0005, 0.025);
            let around = 4.0 * (5.0 - 2.0 * corner) + 2.0 * PI * corner; // one turn covers one perimeter
            let far = (frames[frames.len() - 1][0] - frames[0][0]) as f32;
            close(far, around * 10.0, 0.02 * around * 10.0);
        }
    }

    #[test]
    fn a_slow_car_rises_exactly_as_high_as_the_bump() {
        for width in [12.0, 20.0, 30.0] {
            close(speed_bump(60.0, width, 0.0002, 0.002).0, 10.0, 0.2);
        }
    }

    #[test]
    fn a_fast_car_takes_off_as_energy_conservation_says() {
        // 1, 1.5 and 2 m/s, from _speed_bump in apps/api/lab/templates.py.
        for (width, known) in [(12.0, [10.0, 12.472, 17.775]), (15.0, [10.0, 10.713, 13.798]), (30.0, [10.0; 3])] {
            for (speed, known) in SPEEDS.into_iter().zip(known) {
                close(speed_bump(speed, width, 0.0002, 0.002).0, known, f32::max(0.2, 0.02 * known));
            }
        }
    }

    #[test]
    fn a_cup_moves_at_the_smaller_of_the_slip_and_tip_angles() {
        for mu in FRICTIONS {
            for radius in [2.0, 3.0, 4.2, 5.0] {
                close(cup_tilt(mu, radius, 0.001), mu.min(radius / 7.5).atan().to_degrees(), 0.5);
            }
        }
    }

    #[test]
    fn the_motion_kept_is_the_motion_measured() {
        let (travel, frames) = square_wheel(5.0, 0.5, 0.0005, 0.025);
        let ys = || frames.iter().map(|f| f[1]);
        close((ys().fold(f64::MIN, f64::max) - ys().fold(f64::MAX, f64::min)) as f32, travel, 0.3);
        let (rise, frames) = speed_bump(200.0, 12.0, 0.0002, 0.002);
        close(frames.iter().map(|f| f[1]).fold(f64::MIN, f64::max) as f32 - TYRE * 10.0, rise, 0.1);
        assert!(frames.len() < 300);
    }

    #[test]
    fn the_same_job_gives_the_same_answer_and_bad_ones_are_refused() {
        let job = json!({"template": "square-wheel/1", "params": {"corner_mm": 5}});
        assert_eq!(run(&job), run(&job));
        for bad in [json!({}), json!({"template": "x"}), json!({"template": "square-wheel/1", "params": {"corner_mm": 900}}),
                    json!({"template": "square-wheel/1", "params": {"corner_mm": "5"}})] {
            assert!(run(&bad).is_err());
        }
    }
}
