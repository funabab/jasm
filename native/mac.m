// A desktop player for macOS on top of the emulator's C interface: a window, keys, sound and saves.
// What a game asks of its host (the web, sockets, files, the camera) is in native/ports.m.
// Build and run:  sh native/mac.sh && .blood/jasm-mac GAME.jar [240x320] [GAME.jad]
//
// Keys: arrows, Return for fire, Q and E for the soft keys, digits, - for * and = for #.
// With JASM_LOG set, what the game prints goes to the terminal.
#import <AVFoundation/AVFoundation.h>
#import <Cocoa/Cocoa.h>
#import <os/lock.h>
#include "jasm.h"

void ports_open(uint64_t game, NSString *name);
void ports_serve(void);

static uint64_t game;
static double now_ms(void) { return NSDate.date.timeIntervalSince1970 * 1000; }
static NSString *text(uint32_t what) {
  uint8_t b[4096]; uint32_t n = jm_text(game, what, b, sizeof b);
  return [[NSString alloc] initWithBytes:b length:MIN(n, sizeof b) encoding:NSUTF8StringEncoding] ?: @"";
}

// Sound waits in a ring between the game's clock and the speaker's.
enum { RING = 1 << 15 };
static float ring[RING][2];
static uint32_t head, tail;
static os_unfair_lock lock = OS_UNFAIR_LOCK_INIT;
static void put_sound(void) {
  static float b[RING][2];
  uint32_t n = jm_audio(game, (uint8_t *)b, sizeof b) / 8;
  os_unfair_lock_lock(&lock);
  for (uint32_t i = 0; i < n && head - tail < 8820; i++) memcpy(ring[head++ % RING], b[i], 8);
  os_unfair_lock_unlock(&lock);
}

// Sounds the core has no decoder for, such as MP3: macOS has them.
typedef struct { const uint8_t *b; int64_t n; } Bytes;
static OSStatus bytes_read(void *u, SInt64 at, UInt32 n, void *out, UInt32 *got) { Bytes *d = u; int64_t k = MIN(MAX(d->n - at, 0), n); memcpy(out, d->b + at, k); *got = (UInt32)k; return noErr; }
static SInt64 bytes_size(void *u) { return ((Bytes *)u)->n; }
static NSData *samples(NSData *file, uint32_t *channels, int32_t *rate) {
  Bytes d = { file.bytes, file.length }; AudioFileID a = NULL; ExtAudioFileRef e = NULL; NSMutableData *out = [NSMutableData new];
  if (AudioFileOpenWithCallbacks(&d, bytes_read, NULL, bytes_size, NULL, 0, &a) == noErr && ExtAudioFileWrapAudioFileID(a, false, &e) == noErr) {
    AudioStreamBasicDescription f; UInt32 size = sizeof f;
    if (ExtAudioFileGetProperty(e, kExtAudioFileProperty_FileDataFormat, &size, &f) == noErr && f.mSampleRate > 0) {
      *channels = MIN(MAX(f.mChannelsPerFrame, 1), 2); *rate = f.mSampleRate;
      AudioStreamBasicDescription to = { f.mSampleRate, kAudioFormatLinearPCM, kAudioFormatFlagIsSignedInteger | kAudioFormatFlagIsPacked, *channels * 2, 1, *channels * 2, *channels, 16, 0 };
      static int16_t b[16384];
      if (ExtAudioFileSetProperty(e, kExtAudioFileProperty_ClientDataFormat, sizeof to, &to) == noErr) for (;;) {
        AudioBufferList l = { 1, { { *channels, sizeof b, b } } }; UInt32 n = sizeof b / to.mBytesPerFrame;
        if (ExtAudioFileRead(e, &n, &l) != noErr || !n || out.length > 1 << 26) break;
        [out appendBytes:b length:n * to.mBytesPerFrame];
      }
    }
  }
  if (e) ExtAudioFileDispose(e);
  if (a) AudioFileClose(a);
  return out;
}
static void decode_sounds(void) {
  for (int t; (t = jm_state(game, 7));) {
    uint32_t n = jm_track(game, t, NULL, 0), channels = 1; int32_t rate = 8000;
    NSMutableData *d = [NSMutableData dataWithLength:n]; jm_track(game, t, d.mutableBytes, n);
    NSData *pcm = samples(d, &channels, &rate);
    jm_track_fill(game, t, pcm.bytes, pcm.length, channels, rate);
  }
}

@interface Phone : NSView
@end
@implementation Phone { int w, h; NSMutableData *px; int seen; NSURL *saves; AVAudioEngine *engine; double clock, last; }
- (instancetype)initWithGame:(NSData *)jar size:(NSSize)size saves:(NSURL *)url attrs:(NSData *)attrs name:(NSString *)name {
  self = [super initWithFrame:NSMakeRect(0, 0, size.width * 2, size.height * 2)];
  w = size.width; h = size.height; px = [NSMutableData dataWithLength:w * h * 4]; saves = url; seen = -1;
  NSData *old = [NSData dataWithContentsOfURL:saves];
  clock = now_ms();
  game = jm_open(jar.bytes, jar.length, w, h, clock, (int32_t)NSTimeZone.localTimeZone.secondsFromGMT * 1000, old.bytes, old.length, attrs.bytes, attrs.length);
  ports_open(game, name);
  self.wantsLayer = YES; self.layer.magnificationFilter = kCAFilterNearest; self.layer.contentsGravity = kCAGravityResizeAspect; self.layer.backgroundColor = NSColor.blackColor.CGColor;
  engine = [AVAudioEngine new];
  AVAudioFormat *f = [[AVAudioFormat alloc] initStandardFormatWithSampleRate:44100 channels:2];
  AVAudioSourceNode *node = [[AVAudioSourceNode alloc] initWithFormat:f renderBlock:^OSStatus(BOOL *silent, const AudioTimeStamp *t, AVAudioFrameCount n, AudioBufferList *out) {
    float *l = out->mBuffers[0].mData, *r = out->mBuffers[1].mData;
    os_unfair_lock_lock(&lock);
    for (uint32_t i = 0; i < n; i++) { bool some = tail != head; l[i] = some ? ring[tail % RING][0] : 0; r[i] = some ? ring[tail % RING][1] : 0; tail += some; }
    os_unfair_lock_unlock(&lock);
    return noErr;
  }];
  [engine attachNode:node]; [engine connect:node to:engine.mainMixerNode format:f]; [engine startAndReturnError:nil];
  [NSTimer scheduledTimerWithTimeInterval:1 / 60.0 target:self selector:@selector(tick) userInfo:nil repeats:YES];
  return self;
}
- (void)tick {
  double t = now_ms(), until = clock + (last ? MIN(t - last, 80) : 16), from = t; last = t;
  ports_serve();
  while (clock < until && now_ms() - from < 14) clock = MIN(clock + MAX(jm_advance(game, clock, 20000), 1), until);
  ports_serve();
  decode_sounds();
  if (getenv("JASM_LOG")) { NSString *said = text(1); if (said.length) fputs(said.UTF8String, stderr); }
  put_sound();
  int frame = jm_state(game, 0);
  if (frame != seen) {
    seen = frame; jm_pixels(game, px.mutableBytes, px.length);
    CGDataProviderRef p = CGDataProviderCreateWithCFData((CFDataRef)[px copy]); CGColorSpaceRef c = CGColorSpaceCreateDeviceRGB();
    CGImageRef im = CGImageCreate(w, h, 8, 32, w * 4, c, kCGBitmapByteOrder32Little | kCGImageAlphaNoneSkipFirst, p, NULL, false, kCGRenderingIntentDefault);
    self.layer.contents = (__bridge id)im;
    CGImageRelease(im); CGColorSpaceRelease(c); CGDataProviderRelease(p);
  }
  if (jm_state(game, 4)) [self keep];
  NSString *fault = text(0);
  if (fault.length) { fprintf(stderr, "%s\n", fault.UTF8String); [NSApp terminate:nil]; }
  if (jm_state(game, 1)) [NSApp terminate:nil];
}
- (void)keep {
  uint32_t n = jm_save(game, NULL, 0); NSMutableData *d = [NSMutableData dataWithLength:n];
  jm_save(game, d.mutableBytes, n); [d writeToURL:saves atomically:YES];
}
- (BOOL)acceptsFirstResponder { return YES; }
- (void)press:(NSEvent *)e down:(int)down {
  if (e.isARepeat) return;
  unichar c = e.charactersIgnoringModifiers.length ? [e.charactersIgnoringModifiers.lowercaseString characterAtIndex:0] : 0;
  int k = c == NSUpArrowFunctionKey ? -1 : c == NSDownArrowFunctionKey ? -2 : c == NSLeftArrowFunctionKey ? -3 : c == NSRightArrowFunctionKey ? -4
        : c == '\r' || c == ' ' ? -5 : c == 'q' ? -6 : c == 'e' ? -7 : c == 127 ? -8 : c == '-' ? '*' : c == '=' ? '#' : c >= '0' && c <= '9' ? c : 0;
  // Where text goes in, the keyboard writes: 2 says a character, not a key of the phone.
  if (jm_state(game, 3) && c >= ' ' && c < 127) { if (down) jm_key(game, [e.characters characterAtIndex:0], 2); return; }
  if (k) jm_key(game, k, down);
}
- (void)keyDown:(NSEvent *)e { [self press:e down:1]; }
- (void)keyUp:(NSEvent *)e { [self press:e down:0]; }
- (void)touch:(NSEvent *)e what:(int)what {
  NSPoint p = [self convertPoint:e.locationInWindow fromView:nil]; NSSize s = self.bounds.size; double k = MIN(s.width / w, s.height / h);
  jm_pointer(game, (p.x - (s.width - w * k) / 2) / k, h - (p.y - (s.height - h * k) / 2) / k, what);
}
- (void)mouseDown:(NSEvent *)e { [self touch:e what:0]; }
- (void)mouseUp:(NSEvent *)e { [self touch:e what:1]; }
- (void)mouseDragged:(NSEvent *)e { [self touch:e what:2]; }
@end

@interface Quit : NSObject <NSApplicationDelegate>
@end
@implementation Quit
- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication *)a { return YES; }
@end

int main(int argc, char **argv) {
  @autoreleasepool {
    NSData *jar = argc > 1 ? [NSData dataWithContentsOfFile:@(argv[1])] : nil;
    if (!jar) { fprintf(stderr, "usage: jasm-mac GAME.jar [240x320] [GAME.jad]\n"); return 1; }
    // A JAD, or any file of `Name: value` lines; `@name: value` sets a system property.
    NSData *attrs = argc > 3 ? [NSData dataWithContentsOfFile:@(argv[3])] : nil;
    char size[32] = ""; int w = 240, h = 320;
    jm_probe(jar.bytes, jar.length, 2, (uint8_t *)size, sizeof size - 1);
    if (argc <= 2 || sscanf(argv[2], "%dx%d", &w, &h) != 2) sscanf(size, "%dx%d", &w, &h);
    NSString *name = [[@(argv[1]) lastPathComponent] stringByDeletingPathExtension];
    NSURL *dir = [[NSFileManager.defaultManager URLsForDirectory:NSApplicationSupportDirectory inDomains:NSUserDomainMask][0] URLByAppendingPathComponent:@"Bloody Jasm"];
    [NSFileManager.defaultManager createDirectoryAtURL:dir withIntermediateDirectories:YES attributes:nil error:nil];
    [NSApplication sharedApplication]; NSApp.activationPolicy = NSApplicationActivationPolicyRegular;
    Quit *quit = [Quit new]; NSApp.delegate = quit;
    Phone *phone = [[Phone alloc] initWithGame:jar size:NSMakeSize(w, h) saves:[dir URLByAppendingPathComponent:[name stringByAppendingString:@".rms"]] attrs:attrs name:name];
    NSWindow *win = [[NSWindow alloc] initWithContentRect:phone.frame styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskClosable | NSWindowStyleMaskMiniaturizable | NSWindowStyleMaskResizable backing:NSBackingStoreBuffered defer:NO];
    win.title = text(5).length ? text(5) : name; win.contentView = phone; win.contentAspectRatio = phone.frame.size; [win center];
    [win makeKeyAndOrderFront:nil]; [win makeFirstResponder:phone]; [NSApp activateIgnoringOtherApps:YES];
    [NSApp run];
  }
  return 0;
}
