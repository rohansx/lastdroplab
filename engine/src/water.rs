//! Water in a braking tank, as particles, in Salva. A slice along the road, in metres: nothing varies across the tank.
use salva2d::LiquidWorld;
use salva2d::kernel::CubicSplineKernel;
use salva2d::math::Vector;
use salva2d::object::{Boundary, Fluid, interaction_groups::InteractionGroups};
use salva2d::solver::{DFSPHSolver, XSPHViscosity};

pub const BRAKES: [f32; 3] = [0.4, 0.6, 0.8]; // m/s2: a stop from 0.2, 0.3 and 0.4 m/s in half a second
pub const STEP: f32 = 0.001; // s
pub const EVERY: f32 = 0.025; // s between the frames kept
const TANK: f32 = 0.3;
const DEPTH: f32 = 0.1;
const GRAIN: f32 = 0.003; // spacing of the particles
const NEAR: f32 = 0.025; // the climb is read over this much water next to the wall, weighted towards the wall
const SETTLE: f32 = 2.0;
const STOP: f32 = 0.5;
const WATCH: f32 = 1.5; // from the moment the brakes go on
const POINTS: usize = 11; // places along each compartment where a frame keeps the water's height

/// Depth of the water around `x`: nearby particles, weighted by closeness. At a wall, half the window is outside.
fn depth(water: &[Vector<f32>], area: f32, x: f32, near: f32, wall: bool) -> f32 {
    let weight: f32 = water.iter().map(|p| (1.0 - (p.x - x).abs() / near).max(0.0)).sum();
    weight * area / near * if wall { 2.0 } else { 1.0 }
}

/// Highest climb of the water at the front wall, in mm, and the water's height along the front compartment over time.
///
/// Full-height dividers make equal, separate compartments that all brake alike, so one of them stands for the whole tank.
pub fn tank(dividers: usize, brake: f32) -> (f32, Vec<Vec<f64>>) {
    let len = TANK / (dividers + 1) as f32;
    let columns = (len / GRAIN).round() as i32;
    let d = len / columns as f32;
    let rows = (DEPTH / d).round() as i32;
    let at = |i: i32, j: i32| Vector::new((i as f32 + 0.5) * d, (j as f32 + 0.5) * d);
    let points = (0..columns).flat_map(|i| (0..rows).map(move |j| at(i, j))).collect();
    let mut water = Fluid::new(points, d / 2.0, 1000.0, InteractionGroups::default());
    let area = len * DEPTH / (columns * rows) as f32;
    water.volumes.fill(area); // Salva counts a particle as 80% of its cell, which would lose a fifth of the water
    water.nonpressure_forces.push(Box::new(XSPHViscosity::new(0.01, 0.0)));
    let floor = (-2..columns + 2).flat_map(|i| [at(i, -1), at(i, -2)]);
    let walls = (0..2 * rows).flat_map(|j| [at(-1, j), at(-2, j), at(columns, j), at(columns + 1, j)]);
    let mut w = LiquidWorld::new(DFSPHSolver::<CubicSplineKernel>::new(), d / 2.0, 2.0, 0.0);
    w.add_boundary(Boundary::new(floor.chain(walls).collect(), InteractionGroups::default()));
    let water = w.add_fluid(water);

    let steps = |seconds: f32| (seconds / STEP).round() as usize;
    let (start, calm) = (steps(SETTLE), steps(SETTLE - 0.5));
    let (mut rest, mut high, mut frames) = (0.0, 0.0f32, vec![]);
    for n in 0..start + steps(WATCH) {
        // Seen from the tank, braking is a pull towards the front.
        let pull = if n >= start && n < start + steps(STOP) { brake } else { 0.0 };
        w.step(STEP, &Vector::new(pull, -9.81));
        let fluid = w.fluids_mut().get_mut(water).expect("the water stays in the world");
        if n < calm {
            fluid.velocities.iter_mut().for_each(|v| *v *= 0.98); // still the water before the brakes go on
        }
        let wall = |x: f32| depth(&fluid.positions, area, x, NEAR, true);
        if n >= start {
            high = high.max(wall(len) - rest);
            if (n - start).is_multiple_of(steps(EVERY)) {
                let near = len / (POINTS - 1) as f32;
                frames.push((0..POINTS).map(|i| {
                    let h = depth(&fluid.positions, area, i as f32 * near, near, i == 0 || i == POINTS - 1);
                    (f64::from(h) * 1e4).round() / 10.0
                }).collect());
            }
        } else if n >= start - 100 {
            rest += wall(len) / 100.0;
        }
    }
    (high * 1000.0, frames)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn water_left_alone_stays_still() {
        for dividers in [0, 2, 4] {
            let (rise, _) = tank(dividers, 0.0);
            assert!(rise < 1.0, "{dividers} dividers: rose {rise} mm with no braking");
        }
    }

    #[test]
    fn braking_water_climbs_as_far_as_wave_theory_says() {
        // From _tanker in apps/api/lab/templates.py. The limit was set before the first run.
        for (dividers, known) in [(0, [10.27, 15.41, 20.55]), (1, [4.96, 7.44, 9.92]), (4, [1.76, 2.64, 3.52])] {
            for (brake, known) in BRAKES.into_iter().zip(known) {
                let (rise, frames) = tank(dividers, brake);
                assert!((rise - known).abs() <= f32::max(2.0, 0.15 * known), "{dividers} dividers: {rise}, theory {known}");
                assert_eq!((frames.len(), frames[0].len()), (60, POINTS));
                let level = |f: &Vec<f64>| f[1..POINTS - 1].iter().sum::<f64>() + (f[0] + f[POINTS - 1]) / 2.0;
                assert!(frames.iter().all(|f| (level(f) / (POINTS - 1) as f64 - 100.0).abs() < 1.0), "water was lost");
            }
        }
    }
}
