//! Reprodução de som numa thread dedicada (o `OutputStream` do rodio não é `Send`).
//! O som toca no processo Rust, então funciona mesmo com todas as janelas escondidas.

#[cfg(desktop)]
use rodio::buffer::SamplesBuffer;
#[cfg(desktop)]
use rodio::source::Source;
#[cfg(desktop)]
use rodio::{Decoder, OutputStream, Sink};
use std::fs::File;
use std::io::BufReader;
use std::path::PathBuf;
use std::sync::mpsc::{channel, RecvTimeoutError, Sender};
use std::time::{Duration, Instant};

#[cfg_attr(mobile, allow(dead_code))] // no celular os comandos só são descartados
pub enum AudioCmd {
    /// Toca um arquivo (ou um bipe padrão se `path` for None).
    /// `looped`: repete até `Stop`; `max_secs`: limite de segurança.
    Play { path: Option<PathBuf>, looped: bool, max_secs: u64, volume: f32 },
    Stop,
}

pub struct Audio(pub Sender<AudioCmd>);

#[cfg(desktop)]
fn beep() -> Box<dyn Source<Item = f32> + Send> {
    // Bipe duplo (~1,2 s) gerado em memória; repetível em loop.
    const SR: u32 = 44100;
    let mut v: Vec<f32> = Vec::new();
    let tone = |v: &mut Vec<f32>, f: f32, ms: u32| {
        let n = SR * ms / 1000;
        for i in 0..n {
            let t = i as f32 / SR as f32;
            // envelope curto pra não estalar
            let env = (i.min(n - i) as f32 / 400.0).min(1.0);
            v.push((t * f * std::f32::consts::TAU).sin() * 0.3 * env);
        }
    };
    let silence = |v: &mut Vec<f32>, ms: u32| v.extend(std::iter::repeat(0.0).take((SR * ms / 1000) as usize));
    tone(&mut v, 880.0, 180);
    silence(&mut v, 100);
    tone(&mut v, 1175.0, 220);
    silence(&mut v, 700);
    Box::new(SamplesBuffer::new(1, SR, v))
}

#[cfg(desktop)]
fn load(path: &Option<PathBuf>) -> Option<Box<dyn Source<Item = f32> + Send>> {
    match path {
        Some(p) => {
            let f = File::open(p).ok()?;
            let d = Decoder::new(BufReader::new(f)).ok()?;
            Some(Box::new(d.convert_samples::<f32>()))
        }
        None => Some(beep()),
    }
}

// ponytail: sem som nativo no celular; o alarme chega só como notificação. Tocar pela WebView quando o app estiver aberto, se fizer falta.
#[cfg(mobile)]
pub fn spawn() -> Audio {
    let (tx, rx) = channel::<AudioCmd>();
    std::thread::spawn(move || while rx.recv().is_ok() {});
    Audio(tx)
}

#[cfg(desktop)]
pub fn spawn() -> Audio {
    let (tx, rx) = channel::<AudioCmd>();
    std::thread::spawn(move || {
        let Ok((_stream, handle)) = OutputStream::try_default() else {
            // Sem dispositivo de áudio: só consome os comandos.
            while rx.recv().is_ok() {}
            return;
        };
        let mut sink: Option<Sink> = None;
        // (path, looped, deadline, volume)
        let mut current: Option<(Option<PathBuf>, bool, Instant, f32)> = None;
        loop {
            match rx.recv_timeout(Duration::from_millis(200)) {
                Ok(AudioCmd::Play { path, looped, max_secs, volume }) => {
                    if let Some(s) = sink.take() {
                        s.stop();
                    }
                    if let (Ok(s), Some(src)) = (Sink::try_new(&handle), load(&path).or_else(|| load(&None))) {
                        s.set_volume(volume);
                        s.append(src);
                        sink = Some(s);
                        current = Some((path, looped, Instant::now() + Duration::from_secs(max_secs), volume));
                    }
                }
                Ok(AudioCmd::Stop) => {
                    if let Some(s) = sink.take() {
                        s.stop();
                    }
                    current = None;
                }
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => break,
            }
            // Repetição / limite de tempo.
            if let Some((path, looped, deadline, _vol)) = &current {
                if Instant::now() >= *deadline {
                    if let Some(s) = sink.take() {
                        s.stop();
                    }
                    current = None;
                } else if let Some(s) = &sink {
                    if s.empty() {
                        if *looped {
                            if let Some(src) = load(path).or_else(|| load(&None)) {
                                s.append(src);
                            }
                        } else {
                            sink = None;
                            current = None;
                        }
                    }
                }
            }
        }
    });
    Audio(tx)
}
