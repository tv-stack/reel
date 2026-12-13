// 10-second intro for the (invented) film "Neon Meridian": poster, title, rating, fade out.
// 1920x1080, 30 fps, 300 frames, H.264 (libx264) with the default CPU renderer.
use fframes::{AudioMap, Color, Duration, EncoderOptions, FFramesContext, Frame, RenderOptions, StaticMediaProvider, Svgr, Video, include_media_dir, svgr};
use std::process::ExitCode;

include_media_dir!(pub struct Media, "media");

const D: f32 = 300.;
const FONT: &str = "DM Sans";

/// Piecewise interpolation of `x` over `input` -> `output`, clamped at both ends.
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
fn in_out(t: f32) -> f32 {
    t * t * (3. - 2. * t)
}

struct Intro;
impl Video for Intro {
    const FPS: usize = 30;
    const WIDTH: usize = 1920;
    const HEIGHT: usize = 1080;
    const BACKGROUND_COLOR: Color = Color::BLACK;
    fn duration(&self) -> Duration<'_> {
        Duration::Frames(D as usize)
    }
    fn audio(&self) -> AudioMap<'_> {
        AudioMap::none()
    }
    fn render_frame<'a>(&'a self, frame: Frame, ctx: &FFramesContext<'a, '_>) -> Svgr<'a> {
        let f = frame.index as f32;
        let poster = ctx.get_image("poster.jpg").expect("poster").href();

        // Background: the poster blurred and enlarged, fading in slowly.
        let bg_alpha = lerp(f, &[0., 45.], &[0., 0.35], linear);
        let bg_scale = lerp(f, &[0., D], &[1.1, 1.2], linear);

        // Poster card: rises and fades in, then a slow push.
        let p_alpha = lerp(f, &[0., 30.], &[0., 1.], linear);
        let p_y = lerp(f, &[0., 40.], &[240., 180.], out_cubic);
        let p_scale = lerp(f, &[0., D], &[1., 1.04], linear);

        // Text column.
        let studio_alpha = lerp(f, &[25., 50.], &[0., 1.], linear);
        let title_alpha = lerp(f, &[35., 60.], &[0., 1.], linear);
        let title_x = lerp(f, &[35., 70.], &[860., 800.], out_cubic);
        let bar_w = lerp(f, &[55., 90.], &[0., 360.], out_cubic).max(1.);
        let bar_alpha = if f < 56. { 0. } else { 1. };
        let tag_alpha = lerp(f, &[75., 100.], &[0., 1.], linear);
        let tag_y = lerp(f, &[75., 105.], &[650., 630.], out_cubic);
        let rating_alpha = lerp(f, &[115., 140.], &[0., 1.], linear);
        let rating_x = lerp(f, &[115., 145.], &[840., 800.], out_cubic);
        let date_alpha = lerp(f, &[150., 175.], &[0., 1.], linear);

        // Fade to black over the last 1.5 s; the last frame is fully black.
        let fade = lerp(f, &[255., D - 1.], &[0., 1.], in_out);

        svgr!(
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080" width="1920" height="1080">
                <defs>
                    <filter id="blur" x="-0.2" y="-0.2" width="1.4" height="1.4"><feGaussianBlur stdDeviation="60" /></filter>
                    <filter id="shadow" x="-0.3" y="-0.3" width="1.6" height="1.6"><feDropShadow dx="0" dy="24" stdDeviation="30" flood-color="#000000" flood-opacity="0.7" /></filter>
                    <linearGradient id="shade" x1="0" y1="0" x2="1" y2="0">
                        <stop offset="0" stop-color="#07060c" stop-opacity="0.2" />
                        <stop offset="0.55" stop-color="#07060c" stop-opacity="0.85" />
                        <stop offset="1" stop-color="#07060c" stop-opacity="0.95" />
                    </linearGradient>
                    <clipPath id="pc"><rect x="200" y={p_y} width="480" height="720" rx="14" /></clipPath>
                </defs>
                <rect width="1920" height="1080" fill="#07060c" />
                <g opacity={bg_alpha} transform={format!("translate(960 540) scale({bg_scale}) translate(-960 -540)")}>
                    <image href={poster.clone()} x="0" y="-420" width="1920" height="1920" filter="url(#blur)" preserveAspectRatio="none" />
                </g>
                <rect width="1920" height="1080" fill="url(#shade)" />

                <g opacity={p_alpha} transform={format!("translate(440 540) scale({p_scale}) translate(-440 -540)")}>
                    <rect x="200" y={p_y} width="480" height="720" rx="14" fill="#000" filter="url(#shadow)" />
                    <image href={poster} x="200" y={p_y} width="480" height="720" clip-path="url(#pc)" preserveAspectRatio="none" />
                </g>

                <text x="804" y="420" font-family={FONT} font-size="30" font-weight="500" letter-spacing="8" fill="#9aa3c7" opacity={studio_alpha}>"MERIDIAN PICTURES PRESENTS"</text>
                <text x={title_x} y="540" font-family={FONT} font-size="112" font-weight="500" letter-spacing="2" fill="#ffffff" opacity={title_alpha}>"NEON MERIDIAN"</text>
                <rect x="804" y="574" width={bar_w} height="6" rx="3" fill="#2ef08a" opacity={bar_alpha} />
                <text x="804" y={tag_y} font-family={FONT} font-size="42" font-weight="500" fill="#d6d8ea" opacity={tag_alpha}>"Every horizon has a fault line."</text>

                <g opacity={rating_alpha} transform={format!("translate({} 0)", rating_x - 800.)}>
                    <rect x="804" y="710" width="190" height="96" rx="6" fill="none" stroke="#ffffff" stroke-width="4" />
                    <text x="899" y="778" text-anchor="middle" font-family={FONT} font-size="56" font-weight="500" fill="#ffffff">"PG-13"</text>
                    <text x="1024" y="748" font-family={FONT} font-size="28" font-weight="500" letter-spacing="3" fill="#ffffff">"PARENTS STRONGLY CAUTIONED"</text>
                    <text x="1024" y="790" font-family={FONT} font-size="26" font-weight="500" fill="#a9adc4">"Sci-fi action violence and brief strong language"</text>
                </g>

                <text x="804" y="900" font-family={FONT} font-size="34" font-weight="500" letter-spacing="6" fill="#f2a65a" opacity={date_alpha}>"IN THEATERS MARCH 2027"</text>

                <rect width="1920" height="1080" fill="#000000" opacity={fade} />
            </svg>
        )
    }
}

fn main() -> ExitCode {
    let media = Media::prepare().expect("media");
    fframes::cli::new(
        &Intro,
        RenderOptions {
            media: Some(&media),
            video_encoder_options: EncoderOptions {
                preferred_encoder: Some("libx264"),
                codec_params: Some(&[("crf", "18"), ("preset", "medium")]),
                ..Default::default()
            },
            ..Default::default()
        },
    )
    .run()
}
