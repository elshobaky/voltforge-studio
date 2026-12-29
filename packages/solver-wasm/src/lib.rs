//! VoltForge Rust/WASM Modified Nodal Analysis (MNA) Circuit Physics Solver
//!
//! Features:
//! - Modified Nodal Analysis (MNA) with partial-pivoting LU solver & Gmin conditioning
//! - Trapezoidal integration companion models for Capacitors & Inductors
//! - Newton-Raphson non-linear iteration with SPICE `pnjlim` limiting for Diodes, LEDs, NPN BJTs, and rail-clamped Op-Amps
//! - Real-time Thermal Dissipation & Burnout Integrator (dT/dt = (P - (T - Tamb)/Rth) / Cth)
//! - Complex AC Frequency Sweep (Bode Plot: Magnitude dB & Phase deg)
//! - Dynamic MCU GPIO PinDriver updates for lockstep co-simulation with avr8js

use std::f64::consts::PI;

const GMIN: f64 = 1e-12;
const VT: f64 = 0.02585; // Thermal voltage at 300K (~25.85mV)

#[repr(u32)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ElementKind {
    Resistor = 0,
    Capacitor = 1,
    Inductor = 2,
    VoltageSource = 3,
    SignalGenerator = 4, // param1=vpp/2, param2=freqHz, param3=offset, param4=waveform(0=sin,1=sq,2=tri,3=saw)
    Diode = 5,           // param1=Is, param2=n, param3=Rs
    Led = 6,             // param1=Is, param2=n, param3=Rs, param4=vf_nominal
    NpnBjt = 7,          // n1=C, n2=B, n3=E, param1=Is, param2=betaF
    OpAmp = 8,           // n1=in+, n2=in-, n3=out, param1=gain, param2=vSatPos, param3=vSatNeg
    GpioDriver = 9,      // n1=pin, n2=gnd(0), param1=targetV, param2=rOut(25Ω), param3=enabled(1=out,0=hi-z)
}

impl ElementKind {
    fn from_u32(v: u32) -> Option<Self> {
        match v {
            0 => Some(Self::Resistor),
            1 => Some(Self::Capacitor),
            2 => Some(Self::Inductor),
            3 => Some(Self::VoltageSource),
            4 => Some(Self::SignalGenerator),
            5 => Some(Self::Diode),
            6 => Some(Self::Led),
            7 => Some(Self::NpnBjt),
            8 => Some(Self::OpAmp),
            9 => Some(Self::GpioDriver),
            _ => None,
        }
    }
}

#[derive(Clone, Debug)]
pub struct Element {
    pub kind: ElementKind,
    pub n1: usize,
    pub n2: usize,
    pub n3: usize,
    pub p1: f64,
    pub p2: f64,
    pub p3: f64,
    pub p4: f64,
    // Thermal parameters
    pub r_th: f64,
    pub c_th: f64,
    pub burn_temp_c: f64,
    // Dynamic states
    pub prev_v: f64,
    pub prev_i: f64,
    pub last_v_drop: f64,
    pub last_i: f64,
    pub last_p: f64,
    pub temp_c: f64,
    pub burned: bool,
    // Index of extra branch current variable in MNA (if any)
    pub branch_idx: Option<usize>,
}

impl Element {
    pub fn new(
        kind: ElementKind,
        n1: usize,
        n2: usize,
        n3: usize,
        p1: f64,
        p2: f64,
        p3: f64,
        p4: f64,
        r_th: f64,
        c_th: f64,
        burn_temp_c: f64,
        ambient_temp_c: f64,
    ) -> Self {
        Self {
            kind,
            n1,
            n2,
            n3,
            p1,
            p2,
            p3,
            p4,
            r_th: if r_th > 0.0 { r_th } else { 150.0 },
            c_th: if c_th > 0.0 { c_th } else { 0.1 },
            burn_temp_c: if burn_temp_c > 0.0 { burn_temp_c } else { 160.0 },
            prev_v: 0.0,
            prev_i: 0.0,
            last_v_drop: 0.0,
            last_i: 0.0,
            last_p: 0.0,
            temp_c: ambient_temp_c,
            burned: false,
            branch_idx: None,
        }
    }

    fn is_nonlinear(&self) -> bool {
        matches!(
            self.kind,
            ElementKind::Diode | ElementKind::Led | ElementKind::NpnBjt | ElementKind::OpAmp
        )
    }
}

pub struct CircuitSolver {
    pub node_count: usize,
    pub elements: Vec<Element>,
    pub node_voltages: Vec<f64>,
    pub branch_count: usize,
    pub sim_time: f64,
    pub ambient_temp_c: f64,
    pub enable_thermal_burn: bool,
    // Reusable scratch buffers to minimize heap allocations during real-time stepping
    a_mat: Vec<f64>,
    z_vec: Vec<f64>,
    x_vec: Vec<f64>,
    // Packed telemetry output buffers exposed to JS via WASM linear memory
    pub elem_telemetry: Vec<f64>, // 5 floats per element: [vDrop, currentA, powerW, tempC, burned]
    pub bode_output: Vec<f64>,    // 3 floats per point: [freqHz, magDb, phaseDeg]
}

impl CircuitSolver {
    pub fn new(node_count: usize, ambient_temp_c: f64, enable_thermal_burn: bool) -> Self {
        Self {
            node_count,
            elements: Vec::new(),
            node_voltages: vec![0.0; node_count + 1],
            branch_count: 0,
            sim_time: 0.0,
            ambient_temp_c,
            enable_thermal_burn,
            a_mat: Vec::new(),
            z_vec: Vec::new(),
            x_vec: Vec::new(),
            elem_telemetry: Vec::new(),
            bode_output: Vec::new(),
        }
    }

    pub fn add_element(&mut self, mut elem: Element) -> usize {
        if matches!(
            elem.kind,
            ElementKind::VoltageSource | ElementKind::SignalGenerator
        ) {
            elem.branch_idx = Some(self.branch_count);
            self.branch_count += 1;
        }
        let idx = self.elements.len();
        self.elements.push(elem);
        self.elem_telemetry.resize(self.elements.len() * 5, 0.0);
        idx
    }

    pub fn update_element_params(
        &mut self,
        idx: usize,
        p1: f64,
        p2: f64,
        p3: f64,
        p4: f64,
    ) {
        if let Some(el) = self.elements.get_mut(idx) {
            el.p1 = p1;
            el.p2 = p2;
            el.p3 = p3;
            el.p4 = p4;
        }
    }

    pub fn reset_thermal(&mut self) {
        for el in &mut self.elements {
            el.temp_c = self.ambient_temp_c;
            el.burned = false;
        }
    }

    fn eval_signal_source(el: &Element, t: f64) -> f64 {
        let amp = el.p1;
        let freq = el.p2.max(0.01);
        let offset = el.p3;
        let waveform = el.p4 as i32;
        let phase = (t * freq).fract();
        let val = match waveform {
            0 => (2.0 * PI * freq * t).sin(),
            1 => {
                if phase < 0.5 {
                    1.0
                } else {
                    -1.0
                }
            }
            2 => {
                if phase < 0.25 {
                    4.0 * phase
                } else if phase < 0.75 {
                    2.0 - 4.0 * phase
                } else {
                    4.0 * phase - 4.0
                }
            }
            _ => 2.0 * phase - 1.0,
        };
        offset + amp * val
    }

    /// Exact 1D Newton solver for Shockley diode in series with Rs:
    /// Solves f(vj) = vj + rs * Is * (exp(vj / vte) - 1) - v_term = 0.
    /// Returns (current_a, dynamic_conductance_s) cleanly for any v_term.
    fn eval_diode_with_rs(v_term: f64, is_sat: f64, n_id: f64, rs: f64) -> (f64, f64) {
        let vte = n_id.max(0.5) * VT;
        if v_term <= 0.0 {
            let exp_val = (v_term.max(-20.0) / vte).exp();
            let i_d = is_sat * (exp_val - 1.0) + v_term * GMIN;
            let g_d = (is_sat / vte) * exp_val + GMIN;
            return (i_d, g_d);
        }
        // Analytical upper bound on vj: vj <= vte * ln(v_term / (rs * is_sat) + 1)
        let vj_max = (vte * ((v_term / (rs * is_sat)).max(1.0).ln() + 2.0)).min(v_term);
        let mut vj = vj_max.min(v_term).max(0.0);
        for _ in 0..12 {
            let arg = (vj / vte).min(60.0);
            let exp_val = arg.exp();
            let i_j = is_sat * (exp_val - 1.0);
            let g_j = (is_sat / vte) * exp_val;
            let f = vj + rs * i_j - v_term;
            let df = 1.0 + rs * g_j;
            let step = f / df;
            vj = (vj - step).clamp(0.0, v_term);
            if step.abs() < 1e-9 {
                break;
            }
        }
        let exp_val = (vj / vte).min(60.0).exp();
        let i_d = is_sat * (exp_val - 1.0) + v_term * GMIN;
        let g_j = (is_sat / vte) * exp_val;
        let g_eff = g_j / (1.0 + rs * g_j) + GMIN;
        (i_d, g_eff)
    }

    #[inline]
    fn stamp_conductance(a: &mut [f64], dim: usize, n1: usize, n2: usize, g: f64) {
        if n1 > 0 {
            let i = n1 - 1;
            a[i * dim + i] += g;
            if n2 > 0 {
                let j = n2 - 1;
                a[i * dim + j] -= g;
            }
        }
        if n2 > 0 {
            let j = n2 - 1;
            a[j * dim + j] += g;
            if n1 > 0 {
                let i = n1 - 1;
                a[j * dim + i] -= g;
            }
        }
    }

    #[inline]
    fn stamp_current(z: &mut [f64], n1: usize, n2: usize, i_src: f64) {
        // Positive current flows from n1 to n2 (leaves n1, enters n2)
        if n1 > 0 {
            z[n1 - 1] -= i_src;
        }
        if n2 > 0 {
            z[n2 - 1] += i_src;
        }
    }

    /// Advance the circuit by `dt` seconds using MNA + Newton-Raphson + Thermal update.
    pub fn step(&mut self, dt: f64) -> bool {
        let n = self.node_count;
        let m = self.branch_count;
        let dim = n + m;
        if dim == 0 {
            self.sim_time += dt;
            return true;
        }

        self.sim_time += dt;
        let t = self.sim_time;

        self.a_mat.resize(dim * dim, 0.0);
        self.z_vec.resize(dim, 0.0);
        self.x_vec.resize(dim, 0.0);

        let has_nonlinear = self.elements.iter().any(|e| e.is_nonlinear() && !e.burned);
        let max_iters = if has_nonlinear { 35 } else { 1 };

        // Track previous iteration node voltages for Newton-Raphson linearization
        let mut v_iter = self.node_voltages.clone();
        let mut converged = false;

        for iter in 0..max_iters {
            self.a_mat.fill(0.0);
            self.z_vec.fill(0.0);

            // Gmin conditioning to ground for numerical stability on floating nodes
            for i in 0..n {
                self.a_mat[i * dim + i] += GMIN;
            }

            // Stamp every element into MNA matrix A and RHS vector z
            for el in &self.elements {
                if el.burned {
                    Self::stamp_conductance(&mut self.a_mat, dim, el.n1, el.n2, 1e-9);
                    continue;
                }

                match el.kind {
                    ElementKind::Resistor => {
                        let r = el.p1.max(1e-4);
                        Self::stamp_conductance(&mut self.a_mat, dim, el.n1, el.n2, 1.0 / r);
                    }
                    ElementKind::Capacitor => {
                        let c = el.p1.max(1e-15);
                        let g_eq = (2.0 * c) / dt.max(1e-12);
                        let i_eq = g_eq * el.prev_v + el.prev_i;
                        Self::stamp_conductance(&mut self.a_mat, dim, el.n1, el.n2, g_eq);
                        // Equivalent current source points from n2 to n1 -> -i_eq from n1 to n2
                        Self::stamp_current(&mut self.z_vec, el.n1, el.n2, -i_eq);
                    }
                    ElementKind::Inductor => {
                        let l = el.p1.max(1e-12);
                        let g_eq = dt.max(1e-12) / (2.0 * l);
                        let i_eq = el.prev_i + g_eq * el.prev_v;
                        Self::stamp_conductance(&mut self.a_mat, dim, el.n1, el.n2, g_eq);
                        Self::stamp_current(&mut self.z_vec, el.n1, el.n2, i_eq);
                    }
                    ElementKind::VoltageSource | ElementKind::SignalGenerator => {
                        let b = n + el.branch_idx.unwrap();
                        let v_src = if el.kind == ElementKind::VoltageSource {
                            el.p1
                        } else {
                            Self::eval_signal_source(el, t)
                        };
                        if el.n1 > 0 {
                            let i = el.n1 - 1;
                            self.a_mat[i * dim + b] += 1.0;
                            self.a_mat[b * dim + i] += 1.0;
                        }
                        if el.n2 > 0 {
                            let j = el.n2 - 1;
                            self.a_mat[j * dim + b] -= 1.0;
                            self.a_mat[b * dim + j] -= 1.0;
                        }
                        self.z_vec[b] = v_src;
                    }
                    ElementKind::GpioDriver => {
                        let enabled = el.p3 > 0.5;
                        if enabled {
                            let target_v = el.p1;
                            let r_out = el.p2.max(1.0);
                            let g = 1.0 / r_out;
                            // Norton equivalent: G between n1 and n2(GND), current source g * target_v into n1
                            Self::stamp_conductance(&mut self.a_mat, dim, el.n1, el.n2, g);
                            Self::stamp_current(&mut self.z_vec, el.n1, el.n2, -g * target_v);
                        } else {
                            // High-impedance input (10MΩ input leakage)
                            Self::stamp_conductance(&mut self.a_mat, dim, el.n1, el.n2, 1e-7);
                        }
                    }
                    ElementKind::Diode | ElementKind::Led => {
                        let is_sat = el.p1.max(1e-22);
                        let n_id = el.p2.max(0.5);
                        let rs = el.p3.max(0.1);
                        let v_raw = v_iter[el.n1] - v_iter[el.n2];
                        let (i_eff, g_eff) = Self::eval_diode_with_rs(v_raw, is_sat, n_id, rs);
                        let i_eq = i_eff - g_eff * v_raw;
                        Self::stamp_conductance(&mut self.a_mat, dim, el.n1, el.n2, g_eff);
                        Self::stamp_current(&mut self.z_vec, el.n1, el.n2, i_eq);
                    }
                    ElementKind::NpnBjt => {
                        // n1 = Collector, n2 = Base, n3 = Emitter
                        let is_sat = el.p1.max(1e-18);
                        let bf = el.p2.max(10.0);
                        let br = 2.0;
                        let v_be = (v_iter[el.n2] - v_iter[el.n3]).clamp(-5.0, 0.92);
                        let v_bc = (v_iter[el.n2] - v_iter[el.n1]).clamp(-20.0, 0.92);

                        let exp_be = (v_be / VT).exp();
                        let exp_bc = (v_bc / VT).exp();

                        let i_f = is_sat * (exp_be - 1.0);
                        let i_r = is_sat * (exp_bc - 1.0);
                        let g_f = (is_sat / VT) * exp_be + GMIN;
                        let g_r = (is_sat / VT) * exp_bc + GMIN;

                        // Base-Emitter diode (Ib_f = If / Bf)
                        let g_be = g_f / bf;
                        let i_be_eq = (i_f / bf) - g_be * v_be;
                        Self::stamp_conductance(&mut self.a_mat, dim, el.n2, el.n3, g_be);
                        Self::stamp_current(&mut self.z_vec, el.n2, el.n3, i_be_eq);

                        // Base-Collector diode (Ib_r = Ir / Br)
                        let g_bc = g_r / br;
                        let i_bc_eq = (i_r / br) - g_bc * v_bc;
                        Self::stamp_conductance(&mut self.a_mat, dim, el.n2, el.n1, g_bc);
                        Self::stamp_current(&mut self.z_vec, el.n2, el.n1, i_bc_eq);

                        // Transport current Ic_trans = If - Ir flowing C -> E
                        let i_t = i_f - i_r;
                        let i_t_eq = i_t - g_f * v_be + g_r * v_bc;

                        // Stamp transconductance gm = g_f * (Vb - Ve) into C(+), E(-)
                        if el.n1 > 0 {
                            let c = el.n1 - 1;
                            if el.n2 > 0 { self.a_mat[c * dim + (el.n2 - 1)] += g_f - g_r; }
                            if el.n3 > 0 { self.a_mat[c * dim + (el.n3 - 1)] -= g_f; }
                            self.a_mat[c * dim + c] += g_r;
                        }
                        if el.n3 > 0 {
                            let e = el.n3 - 1;
                            if el.n2 > 0 { self.a_mat[e * dim + (el.n2 - 1)] -= g_f - g_r; }
                            if el.n3 > 0 { self.a_mat[e * dim + (el.n3 - 1)] += g_f; }
                            if el.n1 > 0 { self.a_mat[e * dim + (el.n1 - 1)] -= g_r; }
                        }
                        Self::stamp_current(&mut self.z_vec, el.n1, el.n3, i_t_eq);
                    }
                    ElementKind::OpAmp => {
                        // n1 = in+, n2 = in-, n3 = out
                        // Smooth tanh rail-clamped VCVS with finite Rout = 75Ω
                        let gain = el.p1.max(100.0);
                        let v_pos = if el.p2.abs() > 0.01 { el.p2 } else { 9.0 };
                        let v_neg = if el.p3.abs() > 0.01 { el.p3 } else { -9.0 };
                        let v_mid = 0.5 * (v_pos + v_neg);
                        let v_half = (0.5 * (v_pos - v_neg)).max(0.5);
                        let r_out = 75.0;
                        let g_out = 1.0 / r_out;

                        let v_diff = v_iter[el.n1] - v_iter[el.n2];
                        let u = (gain * v_diff) / v_half;
                        let th = u.tanh();
                        let v_target = v_mid + v_half * th;
                        let dv_dvdiff = gain * (1.0 - th * th);

                        // Output conductance to ground
                        Self::stamp_conductance(&mut self.a_mat, dim, el.n3, 0, g_out);
                        // High input impedance (2 MΩ) between in+ and in-
                        Self::stamp_conductance(&mut self.a_mat, dim, el.n1, el.n2, 5e-7);

                        // Linearized Norton current injected into output node n3:
                        // I_out_src = g_out * (v_target + dv_dvdiff * (v_diff_new - v_diff))
                        if el.n3 > 0 {
                            let o = el.n3 - 1;
                            let gm = g_out * dv_dvdiff;
                            if el.n1 > 0 {
                                self.a_mat[o * dim + (el.n1 - 1)] -= gm;
                            }
                            if el.n2 > 0 {
                                self.a_mat[o * dim + (el.n2 - 1)] += gm;
                            }
                            self.z_vec[o] += g_out * (v_target - dv_dvdiff * v_diff);
                        }
                    }
                }
            }

            if !solve_linear_system(&mut self.a_mat, &mut self.z_vec, &mut self.x_vec, dim) {
                return false;
            }

            // Compute max voltage delta and apply pnjlim damping if nonlinear
            let mut max_delta = 0.0_f64;
            for i in 1..=n {
                let mut v_next = self.x_vec[i - 1];
                if has_nonlinear && iter < max_iters - 1 {
                    let delta = v_next - v_iter[i];
                    if delta.abs() > 1.5 {
                        v_next = v_iter[i] + delta.signum() * 1.5;
                    }
                }
                max_delta = max_delta.max((v_next - v_iter[i]).abs());
                v_iter[i] = v_next;
            }

            if max_delta < 1e-5 {
                converged = true;
                break;
            }
        }

        // Commit solved node voltages
        for i in 1..=n {
            self.node_voltages[i] = v_iter[i];
        }
        self.node_voltages[0] = 0.0;

        // Post-solve: update reactive companion states, currents, power & thermal physics
        for (idx, el) in self.elements.iter_mut().enumerate() {
            let v1 = self.node_voltages[el.n1];
            let v2 = self.node_voltages[el.n2];
            let v_drop = v1 - v2;

            let i_cur = if el.burned {
                v_drop * 1e-9
            } else {
                match el.kind {
                    ElementKind::Resistor => v_drop / el.p1.max(1e-4),
                    ElementKind::Capacitor => {
                        let c = el.p1.max(1e-15);
                        let g_eq = (2.0 * c) / dt.max(1e-12);
                        let i_c = g_eq * (v_drop - el.prev_v) - el.prev_i;
                        el.prev_v = v_drop;
                        el.prev_i = i_c;
                        i_c
                    }
                    ElementKind::Inductor => {
                        let l = el.p1.max(1e-12);
                        let g_eq = dt.max(1e-12) / (2.0 * l);
                        let i_l = el.prev_i + g_eq * (v_drop + el.prev_v);
                        el.prev_v = v_drop;
                        el.prev_i = i_l;
                        i_l
                    }
                    ElementKind::VoltageSource | ElementKind::SignalGenerator => {
                        let b = n + el.branch_idx.unwrap();
                        -self.x_vec[b]
                    }
                    ElementKind::GpioDriver => {
                        if el.p3 > 0.5 {
                            (el.p1 - v_drop) / el.p2.max(1.0)
                        } else {
                            0.0
                        }
                    }
                    ElementKind::Diode | ElementKind::Led => {
                        let is_sat = el.p1.max(1e-22);
                        let n_id = el.p2.max(0.5);
                        let rs = el.p3.max(0.1);
                        let (i_eff, _) = Self::eval_diode_with_rs(v_drop, is_sat, n_id, rs);
                        i_eff
                    }
                    ElementKind::NpnBjt => {
                        let is_sat = el.p1.max(1e-18);
                        let v_be = (self.node_voltages[el.n2] - self.node_voltages[el.n3]).clamp(-5.0, 0.92);
                        let v_bc = (self.node_voltages[el.n2] - self.node_voltages[el.n1]).clamp(-20.0, 0.92);
                        is_sat * ((v_be / VT).exp() - (v_bc / VT).exp())
                    }
                    ElementKind::OpAmp => {
                        let v_out = self.node_voltages[el.n3];
                        let gain = el.p1.max(100.0);
                        let v_pos = if el.p2.abs() > 0.01 { el.p2 } else { 9.0 };
                        let v_neg = if el.p3.abs() > 0.01 { el.p3 } else { -9.0 };
                        let v_mid = 0.5 * (v_pos + v_neg);
                        let v_half = (0.5 * (v_pos - v_neg)).max(0.5);
                        let v_target = v_mid + v_half * ((gain * (v1 - v2)) / v_half).tanh();
                        (v_target - v_out) / 75.0
                    }
                }
            };

            let p_diss = if matches!(
                el.kind,
                ElementKind::VoltageSource | ElementKind::SignalGenerator | ElementKind::OpAmp
            ) {
                (v_drop * i_cur).abs()
            } else {
                (v_drop * i_cur).abs()
            };

            // Thermal integration for passive & semiconductor elements
            if self.enable_thermal_burn
                && matches!(
                    el.kind,
                    ElementKind::Resistor | ElementKind::Led | ElementKind::Diode | ElementKind::NpnBjt
                )
            {
                let cooling = (el.temp_c - self.ambient_temp_c) / el.r_th;
                let dt_temp = ((p_diss - cooling) / el.c_th) * dt;
                el.temp_c = (el.temp_c + dt_temp).clamp(self.ambient_temp_c, 400.0);
                // Fast LED overcurrent fuse protection (> 55mA heats very rapidly)
                if el.kind == ElementKind::Led && i_cur > 0.055 {
                    el.temp_c += (i_cur - 0.055) * 4500.0 * dt;
                }
                if el.temp_c >= el.burn_temp_c {
                    el.burned = true;
                }
            }

            el.last_v_drop = v_drop;
            el.last_i = i_cur;
            el.last_p = p_diss;

            let base = idx * 5;
            self.elem_telemetry[base] = v_drop;
            self.elem_telemetry[base + 1] = i_cur;
            self.elem_telemetry[base + 2] = p_diss;
            self.elem_telemetry[base + 3] = el.temp_c;
            self.elem_telemetry[base + 4] = if el.burned { 1.0 } else { 0.0 };
        }

        converged || !has_nonlinear
    }

    /// Small-Signal AC Frequency Sweep (Bode Plot) in complex MNA domain:
    /// Computes V(out_node) / V(in_node) across `points` logarithmically spaced frequencies.
    pub fn solve_ac_bode(
        &mut self,
        in_node: usize,
        out_node: usize,
        f_start: f64,
        f_stop: f64,
        points: usize,
    ) -> usize {
        let n = self.node_count;
        let m = self.branch_count;
        let dim = n + m;
        self.bode_output.clear();
        if dim == 0 || points == 0 || out_node == 0 || out_node > n {
            return 0;
        }

        let log_start = f_start.max(0.1).log10();
        let log_stop = f_stop.max(f_start * 1.1).log10();

        for k in 0..points {
            let frac = if points > 1 {
                k as f64 / (points - 1) as f64
            } else {
                0.0
            };
            let freq = 10.0_f64.powf(log_start + frac * (log_stop - log_start));
            let omega = 2.0 * PI * freq;

            let mut a = vec![(0.0_f64, 0.0_f64); dim * dim];
            let mut z = vec![(0.0_f64, 0.0_f64); dim];

            for i in 0..n {
                a[i * dim + i].0 += GMIN;
            }

            let mut excited = false;
            for el in &self.elements {
                if el.burned {
                    c_stamp_y(&mut a, dim, el.n1, el.n2, (1e-9, 0.0));
                    continue;
                }
                match el.kind {
                    ElementKind::Resistor => {
                        c_stamp_y(&mut a, dim, el.n1, el.n2, (1.0 / el.p1.max(1e-4), 0.0));
                    }
                    ElementKind::Capacitor => {
                        let y_im = omega * el.p1.max(1e-15);
                        c_stamp_y(&mut a, dim, el.n1, el.n2, (0.0, y_im));
                    }
                    ElementKind::Inductor => {
                        let y_im = -1.0 / (omega * el.p1.max(1e-12)).max(1e-12);
                        c_stamp_y(&mut a, dim, el.n1, el.n2, (0.0, y_im));
                    }
                    ElementKind::VoltageSource | ElementKind::SignalGenerator => {
                        let b = n + el.branch_idx.unwrap();
                        if el.n1 > 0 {
                            let i = el.n1 - 1;
                            a[i * dim + b].0 += 1.0;
                            a[b * dim + i].0 += 1.0;
                        }
                        if el.n2 > 0 {
                            let j = el.n2 - 1;
                            a[j * dim + b].0 -= 1.0;
                            a[b * dim + j].0 -= 1.0;
                        }
                        if el.kind == ElementKind::SignalGenerator {
                            z[b] = (1.0, 0.0); // Unit AC excitation 1∠0°
                            excited = true;
                        } else {
                            z[b] = (0.0, 0.0); // DC sources are AC shorts!
                        }
                    }
                    ElementKind::OpAmp => {
                        let gain = el.p1.max(100.0);
                        let g_out = 1.0 / 75.0;
                        c_stamp_y(&mut a, dim, el.n3, 0, (g_out, 0.0));
                        c_stamp_y(&mut a, dim, el.n1, el.n2, (5e-7, 0.0));
                        if el.n3 > 0 {
                            let o = el.n3 - 1;
                            if el.n1 > 0 { a[o * dim + (el.n1 - 1)].0 -= g_out * gain; }
                            if el.n2 > 0 { a[o * dim + (el.n2 - 1)].0 += g_out * gain; }
                        }
                    }
                    ElementKind::Diode | ElementKind::Led => {
                        // Small-signal linearized conductance at current DC bias
                        let g_ss = (el.last_i.abs() / (el.p2.max(1.0) * VT)).max(1e-7);
                        c_stamp_y(&mut a, dim, el.n1, el.n2, (g_ss, 0.0));
                    }
                    _ => {}
                }
            }

            if !excited && in_node > 0 && in_node <= n {
                z[in_node - 1] = (1.0, 0.0);
            }

            if let Some(sol) = solve_complex_system(&mut a, &mut z, dim) {
                let v_out = sol[out_node - 1];
                let v_in = if in_node > 0 && in_node <= n {
                    sol[in_node - 1]
                } else {
                    (1.0, 0.0)
                };
                let h = c_div(v_out, v_in);
                let mag = (h.0 * h.0 + h.1 * h.1).sqrt().max(1e-9);
                let mag_db = 20.0 * mag.log10();
                let phase_deg = h.1.atan2(h.0) * (180.0 / PI);
                self.bode_output.push(freq);
                self.bode_output.push(mag_db);
                self.bode_output.push(phase_deg);
            }
        }

        self.bode_output.len() / 3
    }
}

/// Gaussian elimination with partial pivoting (in-place on row-major `a` & `b`).
fn solve_linear_system(a: &mut [f64], b: &mut [f64], x: &mut [f64], n: usize) -> bool {
    for k in 0..n {
        let mut pivot_row = k;
        let mut max_val = a[k * n + k].abs();
        for i in (k + 1)..n {
            let v = a[i * n + k].abs();
            if v > max_val {
                max_val = v;
                pivot_row = i;
            }
        }
        if max_val < 1e-18 {
            return false;
        }
        if pivot_row != k {
            for j in k..n {
                a.swap(k * n + j, pivot_row * n + j);
            }
            b.swap(k, pivot_row);
        }
        let pivot = a[k * n + k];
        for i in (k + 1)..n {
            let factor = a[i * n + k] / pivot;
            if factor.abs() < 1e-18 {
                continue;
            }
            a[i * n + k] = 0.0;
            for j in (k + 1)..n {
                a[i * n + j] -= factor * a[k * n + j];
            }
            b[i] -= factor * b[k];
        }
    }

    for i in (0..n).rev() {
        let mut sum = b[i];
        for j in (i + 1)..n {
            sum -= a[i * n + j] * x[j];
        }
        let diag = a[i * n + i];
        if diag.abs() < 1e-18 {
            return false;
        }
        x[i] = sum / diag;
    }
    true
}

#[inline]
fn c_add(a: (f64, f64), b: (f64, f64)) -> (f64, f64) { (a.0 + b.0, a.1 + b.1) }
#[inline]
fn c_sub(a: (f64, f64), b: (f64, f64)) -> (f64, f64) { (a.0 - b.0, a.1 - b.1) }
#[inline]
fn c_mul(a: (f64, f64), b: (f64, f64)) -> (f64, f64) { (a.0 * b.0 - a.1 * b.1, a.0 * b.1 + a.1 * b.0) }
#[inline]
fn c_div(a: (f64, f64), b: (f64, f64)) -> (f64, f64) {
    let denom = b.0 * b.0 + b.1 * b.1;
    if denom < 1e-30 {
        return (0.0, 0.0);
    }
    ((a.0 * b.0 + a.1 * b.1) / denom, (a.1 * b.0 - a.0 * b.1) / denom)
}
#[inline]
fn c_abs2(a: (f64, f64)) -> f64 { a.0 * a.0 + a.1 * a.1 }

fn c_stamp_y(a: &mut [(f64, f64)], dim: usize, n1: usize, n2: usize, y: (f64, f64)) {
    if n1 > 0 {
        let i = n1 - 1;
        a[i * dim + i] = c_add(a[i * dim + i], y);
        if n2 > 0 {
            let j = n2 - 1;
            a[i * dim + j] = c_sub(a[i * dim + j], y);
        }
    }
    if n2 > 0 {
        let j = n2 - 1;
        a[j * dim + j] = c_add(a[j * dim + j], y);
        if n1 > 0 {
            let i = n1 - 1;
            a[j * dim + i] = c_sub(a[j * dim + i], y);
        }
    }
}

fn solve_complex_system(
    a: &mut [(f64, f64)],
    b: &mut [(f64, f64)],
    n: usize,
) -> Option<Vec<(f64, f64)>> {
    for k in 0..n {
        let mut pivot_row = k;
        let mut max_v = c_abs2(a[k * n + k]);
        for i in (k + 1)..n {
            let v = c_abs2(a[i * n + k]);
            if v > max_v {
                max_v = v;
                pivot_row = i;
            }
        }
        if max_v < 1e-30 {
            return None;
        }
        if pivot_row != k {
            for j in k..n {
                a.swap(k * n + j, pivot_row * n + j);
            }
            b.swap(k, pivot_row);
        }
        let pivot = a[k * n + k];
        for i in (k + 1)..n {
            let factor = c_div(a[i * n + k], pivot);
            if c_abs2(factor) < 1e-30 {
                continue;
            }
            for j in (k + 1)..n {
                let prod = c_mul(factor, a[k * n + j]);
                a[i * n + j] = c_sub(a[i * n + j], prod);
            }
            let bprod = c_mul(factor, b[k]);
            b[i] = c_sub(b[i], bprod);
        }
    }
    let mut x = vec![(0.0, 0.0); n];
    for i in (0..n).rev() {
        let mut sum = b[i];
        for j in (i + 1)..n {
            sum = c_sub(sum, c_mul(a[i * n + j], x[j]));
        }
        x[i] = c_div(sum, a[i * n + i]);
    }
    Some(x)
}

// ============================================================================
// C-ABI WebAssembly Exports (Zero-Copy Linear Memory Access from Web Worker)
// ============================================================================

#[no_mangle]
pub extern "C" fn solver_new(
    node_count: u32,
    ambient_temp_c: f64,
    enable_thermal_burn: u32,
) -> *mut CircuitSolver {
    let solver = Box::new(CircuitSolver::new(
        node_count as usize,
        ambient_temp_c,
        enable_thermal_burn != 0,
    ));
    Box::into_raw(solver)
}

#[no_mangle]
pub extern "C" fn solver_free(ptr: *mut CircuitSolver) {
    if !ptr.is_null() {
        unsafe {
            drop(Box::from_raw(ptr));
        }
    }
}

#[no_mangle]
pub extern "C" fn solver_add_element(
    ptr: *mut CircuitSolver,
    kind: u32,
    n1: u32,
    n2: u32,
    n3: u32,
    p1: f64,
    p2: f64,
    p3: f64,
    p4: f64,
    r_th: f64,
    c_th: f64,
    burn_temp_c: f64,
) -> i32 {
    if ptr.is_null() {
        return -1;
    }
    let solver = unsafe { &mut *ptr };
    let Some(ekind) = ElementKind::from_u32(kind) else {
        return -1;
    };
    let elem = Element::new(
        ekind,
        n1 as usize,
        n2 as usize,
        n3 as usize,
        p1,
        p2,
        p3,
        p4,
        r_th,
        c_th,
        burn_temp_c,
        solver.ambient_temp_c,
    );
    solver.add_element(elem) as i32
}

#[no_mangle]
pub extern "C" fn solver_update_element(
    ptr: *mut CircuitSolver,
    idx: u32,
    p1: f64,
    p2: f64,
    p3: f64,
    p4: f64,
) {
    if ptr.is_null() {
        return;
    }
    let solver = unsafe { &mut *ptr };
    solver.update_element_params(idx as usize, p1, p2, p3, p4);
}

#[no_mangle]
pub extern "C" fn solver_step(ptr: *mut CircuitSolver, dt: f64) -> u32 {
    if ptr.is_null() {
        return 0;
    }
    let solver = unsafe { &mut *ptr };
    if solver.step(dt) { 1 } else { 0 }
}

#[no_mangle]
pub extern "C" fn solver_reset_thermal(ptr: *mut CircuitSolver) {
    if ptr.is_null() {
        return;
    }
    let solver = unsafe { &mut *ptr };
    solver.reset_thermal();
}

#[no_mangle]
pub extern "C" fn solver_get_sim_time(ptr: *const CircuitSolver) -> f64 {
    if ptr.is_null() {
        return 0.0;
    }
    unsafe { (*ptr).sim_time }
}

#[no_mangle]
pub extern "C" fn solver_node_voltages_ptr(ptr: *const CircuitSolver) -> *const f64 {
    if ptr.is_null() {
        return std::ptr::null();
    }
    unsafe { (*ptr).node_voltages.as_ptr() }
}

#[no_mangle]
pub extern "C" fn solver_elem_telemetry_ptr(ptr: *const CircuitSolver) -> *const f64 {
    if ptr.is_null() {
        return std::ptr::null();
    }
    unsafe { (*ptr).elem_telemetry.as_ptr() }
}

#[no_mangle]
pub extern "C" fn solver_solve_bode(
    ptr: *mut CircuitSolver,
    in_node: u32,
    out_node: u32,
    f_start: f64,
    f_stop: f64,
    points: u32,
) -> u32 {
    if ptr.is_null() {
        return 0;
    }
    let solver = unsafe { &mut *ptr };
    solver.solve_ac_bode(
        in_node as usize,
        out_node as usize,
        f_start,
        f_stop,
        points as usize,
    ) as u32
}

#[no_mangle]
pub extern "C" fn solver_bode_ptr(ptr: *const CircuitSolver) -> *const f64 {
    if ptr.is_null() {
        return std::ptr::null();
    }
    unsafe { (*ptr).bode_output.as_ptr() }
}

// ============================================================================
// Physics Verification Unit Tests (`cargo test`)
// ============================================================================

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_voltage_divider_ohms_law() {
        // 10V -> R1(2k) -> Node 2 -> R2(3k) -> GND(0) => V2 = 6.0V, I = 2mA
        let mut s = CircuitSolver::new(2, 25.0, false);
        s.add_element(Element::new(ElementKind::VoltageSource, 1, 0, 0, 10.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 25.0));
        let r1 = s.add_element(Element::new(ElementKind::Resistor, 1, 2, 0, 2000.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 25.0));
        let r2 = s.add_element(Element::new(ElementKind::Resistor, 2, 0, 0, 3000.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 25.0));
        assert!(s.step(1e-3));
        assert!((s.node_voltages[1] - 10.0).abs() < 1e-6);
        assert!((s.node_voltages[2] - 6.0).abs() < 1e-6);
        assert!((s.elements[r1].last_i - 0.002).abs() < 1e-6);
        assert!((s.elements[r2].last_i - 0.002).abs() < 1e-6);
    }

    #[test]
    fn test_rc_step_response_and_bode_cutoff() {
        // R = 1kΩ, C = 100nF => tau = 100us, fc = 1 / (2*pi*R*C) = 1591.55 Hz (-3.01 dB, -45 deg)
        let mut s = CircuitSolver::new(2, 25.0, false);
        s.add_element(Element::new(ElementKind::SignalGenerator, 1, 0, 0, 1.0, 1000.0, 0.0, 0.0, 0.0, 0.0, 0.0, 25.0));
        s.add_element(Element::new(ElementKind::Resistor, 1, 2, 0, 1000.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 25.0));
        s.add_element(Element::new(ElementKind::Capacitor, 2, 0, 0, 1e-7, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 25.0));

        // Exact Bode evaluation at cutoff frequency 1591.5494 Hz
        let pts = s.solve_ac_bode(1, 2, 1591.5494, 1591.5494, 1);
        assert_eq!(pts, 1);
        let mag_db = s.bode_output[1];
        let phase_deg = s.bode_output[2];
        assert!((mag_db - (-3.0103)).abs() < 0.05, "Expected -3.01 dB, got {mag_db}");
        assert!((phase_deg - (-45.0)).abs() < 0.2, "Expected -45 deg, got {phase_deg}");
    }

    #[test]
    fn test_led_forward_drop_and_thermal_burn() {
        // 9V -> R(10Ω) -> LED -> GND should trigger rapid overcurrent burnout
        let mut s = CircuitSolver::new(2, 25.0, true);
        s.add_element(Element::new(ElementKind::VoltageSource, 1, 0, 0, 9.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 25.0));
        s.add_element(Element::new(ElementKind::Resistor, 1, 2, 0, 10.0, 0.0, 0.0, 0.0, 180.0, 0.08, 175.0, 25.0));
        let led = s.add_element(Element::new(ElementKind::Led, 2, 0, 0, 1e-18, 1.9, 6.0, 2.0, 250.0, 0.04, 150.0, 25.0));

        for _ in 0..200 {
            s.step(0.01);
        }
        assert!(s.elements[led].burned, "LED should burn under 9V/10Ω overload");
    }

    #[test]
    fn test_inverting_opamp_gain() {
        // Vin = 1.0V -> R1(1k) -> V-(Node 2) -> R2(4.7k) -> Vout(Node 3), V+ = GND(0)
        // Expected Vout ≈ -4.7V
        let mut s = CircuitSolver::new(3, 25.0, false);
        s.add_element(Element::new(ElementKind::VoltageSource, 1, 0, 0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 25.0));
        s.add_element(Element::new(ElementKind::Resistor, 1, 2, 0, 1000.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 25.0));
        s.add_element(Element::new(ElementKind::Resistor, 2, 3, 0, 4700.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 25.0));
        s.add_element(Element::new(ElementKind::OpAmp, 0, 2, 3, 100_000.0, 9.0, -9.0, 0.0, 0.0, 0.0, 0.0, 25.0));
        assert!(s.step(1e-3));
        assert!(
            (s.node_voltages[3] - (-4.7)).abs() < 0.05,
            "Expected Vout ≈ -4.7V, got {}",
            s.node_voltages[3]
        );
    }
}
