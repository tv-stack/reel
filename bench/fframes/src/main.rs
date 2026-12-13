// The three bench scenes with FFrames (CPU renderer by default, `--renderer gpu` for Skia on Metal). Every frame is set from its number, with
// the same moves as bench/reel/scenes. BENCH_SCENE picks the scene (title, posters, blur) and
// BENCH_ENCODER the encoder (libx264, or h264_videotoolbox for the hardware one).
use fframes::cli;
use fframes::{AudioMap, Color, Duration, EncoderOptions, FFramesContext, Frame, RenderOptions, StaticMediaProvider, Svgr, Video, include_media_dir, svgr};
use fframes_skia_renderer::cli::SkiaRenderers;
use fframes_skia_renderer::{SkiaPipelineConcurrencyPolicy, SkiaPipelineConfig};
use std::process::ExitCode;

include_media_dir!(pub struct Media, "media");

const D: usize = 300;
const FONT: &str = "DM Sans";

fn lerp(x: f32, input: &[f32], output: &[f32], ease: fn(f32) -> f32) -> f32 {
    if x <= input[0] {
        return output[0];
    }
    for i in 1..input.len() {
        if x <= input[i] {
            let t = (x - input[i - 1]) / (input[i] - input[i - 1]);
            return output[i - 1] + (output[i] - output[i - 1]) * ease(t);
        }
    }
    output[output.len() - 1]
}
fn linear(t: f32) -> f32 {
    t
}
fn out_cubic(t: f32) -> f32 {
    1. - (1. - t).powi(3)
}
fn out_quad(t: f32) -> f32 {
    1. - (1. - t).powi(2)
}
/// Mass 1, stiffness 100, the given damping, from 0 to 1.
fn spring(frame: usize, fps: usize, damping: f32) -> f32 {
    let (mut x, mut v) = (0f32, 0f32);
    for _ in 0..(frame * 1000 / fps) {
        let a = -100. * (x - 1.) - damping * v;
        v += a / 1000.;
        x += v / 1000.;
    }
    x
}

struct Title;
impl Video for Title {
    const FPS: usize = 30;
    const WIDTH: usize = 1920;
    const HEIGHT: usize = 1080;
    const BACKGROUND_COLOR: Color = Color::BLACK;
    fn duration(&self) -> Duration<'_> {
        Duration::Frames(D)
    }
    fn audio(&self) -> AudioMap<'_> {
        AudioMap::none()
    }
    fn render_frame<'a>(&'a self, frame: Frame, _ctx: &FFramesContext<'a, '_>) -> Svgr<'a> {
        let f = frame.index as f32;
        let enter = spring(frame.index, 30, 14.);
        let out = lerp(f, &[D as f32 - 30., D as f32 - 1.], &[1., 0.], linear);
        let title_x = -1400. + 1560. * enter;
        let title_scale = lerp(f, &[0., D as f32], &[1., 1.06], linear);
        let bar_w = lerp(f, &[15., 45.], &[0.5, 640.], out_cubic);
        let sub_alpha = lerp(f, &[30., 60.], &[0., 1.], linear).min(out);
        let sub_y = lerp(f, &[30., 60.], &[580., 540.], out_quad);
        let ticker_x = lerp(f, &[0., D as f32], &[1920., -1400.], linear);
        svgr!(
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080" width="1920" height="1080">
                <defs>
                    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0" stop-color="#141a33" />
                        <stop offset="1" stop-color="#3a1030" />
                    </linearGradient>
                </defs>
                <rect width="1920" height="1080" fill="#0b0d17" />
                <rect width="1920" height="1080" fill="url(#bg)" opacity={out} />
                <rect x="160" y="500" width={bar_w} height="8" rx="4" fill="#f5c518" opacity={out} />
                <g opacity={out} transform={format!("translate({title_x} 330) scale({title_scale})")}>
                    <text x="0" y="110" font-family={FONT} font-size="128" font-weight="500" fill="#ffffff">"THE LAST LIGHTHOUSE"</text>
                </g>
                <text x="160" y={sub_y + 44.} font-family={FONT} font-size="44" font-weight="500" fill="#c9cbe0" opacity={sub_alpha}>"A film about the sea, the dark and the people who keep watch"</text>
                <text x={ticker_x} y="976" font-family={FONT} font-size="36" font-weight="500" fill="#8088b0" opacity={out}>"IN THEATERS DECEMBER 2026  •  IN THEATERS DECEMBER 2026  •  IN THEATERS DECEMBER 2026"</text>
            </svg>
        )
    }
}

struct Posters;
impl Video for Posters {
    const FPS: usize = 30;
    const WIDTH: usize = 1920;
    const HEIGHT: usize = 1080;
    const BACKGROUND_COLOR: Color = Color::BLACK;
    fn duration(&self) -> Duration<'_> {
        Duration::Frames(D)
    }
    fn audio(&self) -> AudioMap<'_> {
        AudioMap::none()
    }
    fn render_frame<'a>(&'a self, frame: Frame, ctx: &FFramesContext<'a, '_>) -> Svgr<'a> {
        const PITCH_X: f32 = 232.;
        let span = 10. * PITCH_X;
        let f = frame.index as f32;
        let cards = (0..50)
            .map(|n| {
                let (r, i) = (n / 10, n % 10);
                let (from, to) = if r % 2 == 0 { (-span + 1920., 0.) } else { (0., -span + 1920.) };
                let row_x = lerp(f, &[0., D as f32 - 1.], &[from, to], linear);
                let x = row_x + i as f32 * PITCH_X + (PITCH_X - 136.) / 2.;
                let y = 6. + r as f32 * 216.;
                let href = ctx.get_image(format!("p{:02}.jpg", n + 1)).expect("poster").href();
                svgr!(
                    <g>
                        <clipPath id={format!("c{n}")}><rect x={x} y={y} width="136" height="204" rx="12" /></clipPath>
                        <image href={href} x={x} y={y} width="136" height="204" clip-path={format!("url(#c{n})")} preserveAspectRatio="none" />
                    </g>
                )
            })
            .collect::<Svgr>();
        svgr!(
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080" width="1920" height="1080">
                <rect width="1920" height="1080" fill="#101010" />
                {cards}
            </svg>
        )
    }
}

struct Blur;
impl Video for Blur {
    const FPS: usize = 30;
    const WIDTH: usize = 1920;
    const HEIGHT: usize = 1080;
    const BACKGROUND_COLOR: Color = Color::BLACK;
    fn duration(&self) -> Duration<'_> {
        Duration::Frames(D)
    }
    fn audio(&self) -> AudioMap<'_> {
        AudioMap::none()
    }
    fn render_frame<'a>(&'a self, frame: Frame, ctx: &FFramesContext<'a, '_>) -> Svgr<'a> {
        const EACH: f32 = 50.;
        let f = frame.index as f32;
        let slides = (0..6)
            .filter_map(|i| {
                let local = f - i as f32 * EACH;
                let alpha = if i == 0 {
                    lerp(local, &[EACH, EACH + 10.], &[1., 0.], linear)
                } else {
                    let last = if i == 5 { 1. } else { 0. };
                    lerp(local, &[-10., 0., EACH, EACH + 10.], &[0., 1., 1., last], linear)
                };
                if alpha <= 0. {
                    return None;
                }
                let s = lerp(local, &[-10., EACH + 10.], &[1., 1.12], linear);
                let y = lerp(local, &[-10., 15.], &[300., 180.], out_cubic);
                let href = ctx.get_image(format!("photo{}.jpg", i + 1)).expect("photo").href();
                Some(svgr!(
                    <g opacity={alpha}>
                        <g transform={format!("translate(960 540) scale({s}) translate(-960 -540)")}>
                            <image href={href.clone()} width="1920" height="1080" filter="url(#blur)" preserveAspectRatio="none" />
                        </g>
                        <clipPath id={format!("c{i}")}><rect x="320" y={y} width="1280" height="720" rx="16" /></clipPath>
                        <rect x="320" y={y} width="1280" height="720" rx="16" fill="#000" filter="url(#shadow)" />
                        <image href={href} x="320" y={y} width="1280" height="720" clip-path={format!("url(#c{i})")} preserveAspectRatio="none" />
                    </g>
                ))
            })
            .collect::<Svgr>();
        svgr!(
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080" width="1920" height="1080">
                <defs>
                    <filter id="blur" x="-0.1" y="-0.1" width="1.2" height="1.2"><feGaussianBlur stdDeviation="24" /></filter>
                    <filter id="shadow" x="-0.2" y="-0.2" width="1.4" height="1.4"><feDropShadow dx="0" dy="12" stdDeviation="20" flood-color="#000000" flood-opacity="0.67" /></filter>
                </defs>
                <rect width="1920" height="1080" fill="#000000" />
                {slides}
            </svg>
        )
    }
}

fn run<V: Video + Send + Sync>(video: &V, media: &Media, encoder: &'static str) -> ExitCode {
    let params: &'static [(&'static str, &'static str)] =
        if encoder == "libx264" { &[("crf", "18"), ("preset", "medium")] } else { &[("b", "8M")] };
    cli::new(
        video,
        RenderOptions {
            media: Some(media),
            video_encoder_options: EncoderOptions {
                preferred_encoder: Some(encoder),
                codec_params: Some(params),
                ..Default::default()
            },
            ..Default::default()
        },
    )
    // `--renderer gpu` (Skia on Metal) and `--renderer skia-cpu`; the default is the CPU backend.
    .renderers(SkiaRenderers::gpu(SkiaPipelineConfig {
        concurrency_policy: SkiaPipelineConcurrencyPolicy::MaxPerformance,
        ..Default::default()
    }))
    .run()
}

fn main() -> ExitCode {
    let media = Media::prepare().expect("media");
    let encoder: &'static str = match std::env::var("BENCH_ENCODER").as_deref() {
        Ok("h264_videotoolbox") => "h264_videotoolbox",
        _ => "libx264",
    };
    match std::env::var("BENCH_SCENE").as_deref() {
        Ok("posters") => run(&Posters, &media, encoder),
        Ok("blur") => run(&Blur, &media, encoder),
        _ => run(&Title, &media, encoder),
    }
}
