#import <AVFoundation/AVFoundation.h>
#import <Cocoa/Cocoa.h>
#import <os/lock.h>
#include "jasm.h"

void ports_open(uint64_t game, NSString *name);
void ports_serve(void);

enum GameState { STATE_FRAME = 0, STATE_ENDED = 1, STATE_TEXT_ENTRY = 3, STATE_SAVES_CHANGED = 4, STATE_UNDECODED_TRACK = 7 };
enum GameText { TEXT_FAULT = 0, TEXT_LOG = 1, TEXT_TITLE = 5 };
enum { PROBE_SCREEN_SIZE = 2 };
enum KeyEvent { KEY_RELEASED = 0, KEY_PRESSED = 1, CHARACTER_TYPED = 2 };
enum PointerEvent { POINTER_PRESSED = 0, POINTER_RELEASED = 1, POINTER_DRAGGED = 2 };
enum MidpKey { KEY_UP = -1, KEY_DOWN = -2, KEY_LEFT = -3, KEY_RIGHT = -4, KEY_FIRE = -5, KEY_SOFT_LEFT = -6, KEY_SOFT_RIGHT = -7, KEY_CLEAR = -8 };

enum { SAMPLE_RATE = 44100, SOUND_AHEAD_FRAMES = SAMPLE_RATE / 5, MAX_DECODED_BYTES = 1 << 26, BACKSPACE = 127 };

static uint64_t game;
static double now_ms(void) { return NSDate.date.timeIntervalSince1970 * 1000; }
static NSString *game_text(enum GameText what) {
  uint8_t b[4096]; uint32_t n = jm_text(game, what, b, sizeof b);
  return [[NSString alloc] initWithBytes:b length:MIN(n, sizeof b) encoding:NSUTF8StringEncoding] ?: @"";
}

enum { SOUND_RING_FRAMES = 1 << 15 };
static float sound_ring[SOUND_RING_FRAMES][2];
static uint32_t sound_written, sound_played;
static os_unfair_lock sound_lock = OS_UNFAIR_LOCK_INIT;
static void queue_sound(void) {
  static float frames[SOUND_RING_FRAMES][2];
  uint32_t n = jm_audio(game, (uint8_t *)frames, sizeof frames) / sizeof frames[0];
  os_unfair_lock_lock(&sound_lock);
  for (uint32_t i = 0; i < n && sound_written - sound_played < SOUND_AHEAD_FRAMES; i++) memcpy(sound_ring[sound_written++ % SOUND_RING_FRAMES], frames[i], sizeof frames[0]);
  os_unfair_lock_unlock(&sound_lock);
}

typedef struct { const uint8_t *bytes; int64_t length; } SoundFile;
static OSStatus sound_file_read(void *user, SInt64 at, UInt32 wanted, void *out, UInt32 *got) {
  SoundFile *file = user;
  int64_t n = MIN(MAX(file->length - at, 0), wanted);
  memcpy(out, file->bytes + at, n);
  *got = (UInt32)n;
  return noErr;
}
static SInt64 sound_file_size(void *user) { return ((SoundFile *)user)->length; }
static NSData *decode_with_audio_toolbox(NSData *data, uint32_t *channels, int32_t *rate) {
  SoundFile sound = { data.bytes, data.length };
  AudioFileID file = NULL;
  ExtAudioFileRef reader = NULL;
  NSMutableData *samples = [NSMutableData new];
  if (AudioFileOpenWithCallbacks(&sound, sound_file_read, NULL, sound_file_size, NULL, 0, &file) == noErr && ExtAudioFileWrapAudioFileID(file, false, &reader) == noErr) {
    AudioStreamBasicDescription from; UInt32 size = sizeof from;
    if (ExtAudioFileGetProperty(reader, kExtAudioFileProperty_FileDataFormat, &size, &from) == noErr && from.mSampleRate > 0) {
      *channels = MIN(MAX(from.mChannelsPerFrame, 1), 2);
      *rate = from.mSampleRate;
      AudioStreamBasicDescription to = { from.mSampleRate, kAudioFormatLinearPCM, kAudioFormatFlagIsSignedInteger | kAudioFormatFlagIsPacked, *channels * 2, 1, *channels * 2, *channels, 16, 0 };
      static int16_t block[16384];
      if (ExtAudioFileSetProperty(reader, kExtAudioFileProperty_ClientDataFormat, sizeof to, &to) == noErr) for (;;) {
        AudioBufferList list = { 1, { { *channels, sizeof block, block } } };
        UInt32 frames = sizeof block / to.mBytesPerFrame;
        if (ExtAudioFileRead(reader, &frames, &list) != noErr || !frames || samples.length > MAX_DECODED_BYTES) break;
        [samples appendBytes:block length:frames * to.mBytesPerFrame];
      }
    }
  }
  if (reader) ExtAudioFileDispose(reader);
  if (file) AudioFileClose(file);
  return samples;
}
static void decode_sounds_the_core_cannot(void) {
  for (int track; (track = jm_state(game, STATE_UNDECODED_TRACK));) {
    uint32_t n = jm_track(game, track, NULL, 0), channels = 1; int32_t rate = 8000;
    NSMutableData *file = [NSMutableData dataWithLength:n]; jm_track(game, track, file.mutableBytes, n);
    NSData *samples = decode_with_audio_toolbox(file, &channels, &rate);
    jm_track_fill(game, track, samples.bytes, samples.length, channels, rate);
  }
}

@interface Phone : NSView
@end
@implementation Phone { int w, h; NSMutableData *px; int shownFrame; NSURL *saves; AVAudioEngine *engine; double clock, lastTick; }
- (instancetype)initWithGame:(NSData *)jar size:(NSSize)size saves:(NSURL *)url attrs:(NSData *)attrs name:(NSString *)name {
  self = [super initWithFrame:NSMakeRect(0, 0, size.width * 2, size.height * 2)];
  w = size.width; h = size.height; px = [NSMutableData dataWithLength:w * h * 4]; saves = url; shownFrame = -1;
  NSData *old = [NSData dataWithContentsOfURL:saves];
  clock = now_ms();
  game = jm_open(jar.bytes, jar.length, w, h, clock, (int32_t)NSTimeZone.localTimeZone.secondsFromGMT * 1000, old.bytes, old.length, attrs.bytes, attrs.length);
  ports_open(game, name);
  self.wantsLayer = YES; self.layer.magnificationFilter = kCAFilterNearest; self.layer.contentsGravity = kCAGravityResizeAspect; self.layer.backgroundColor = NSColor.blackColor.CGColor;
  engine = [AVAudioEngine new];
  AVAudioFormat *f = [[AVAudioFormat alloc] initStandardFormatWithSampleRate:SAMPLE_RATE channels:2];
  AVAudioSourceNode *node = [[AVAudioSourceNode alloc] initWithFormat:f renderBlock:^OSStatus(BOOL *silent, const AudioTimeStamp *t, AVAudioFrameCount n, AudioBufferList *out) {
    float *l = out->mBuffers[0].mData, *r = out->mBuffers[1].mData;
    os_unfair_lock_lock(&sound_lock);
    for (uint32_t i = 0; i < n; i++) {
      bool hasFrame = sound_played != sound_written;
      float *frame = sound_ring[sound_played % SOUND_RING_FRAMES];
      l[i] = hasFrame ? frame[0] : 0;
      r[i] = hasFrame ? frame[1] : 0;
      sound_played += hasFrame;
    }
    os_unfair_lock_unlock(&sound_lock);
    return noErr;
  }];
  [engine attachNode:node]; [engine connect:node to:engine.mainMixerNode format:f]; [engine startAndReturnError:nil];
  [NSTimer scheduledTimerWithTimeInterval:1 / 60.0 target:self selector:@selector(tick) userInfo:nil repeats:YES];
  return self;
}
- (void)tick {
  double now = now_ms(), until = clock + (lastTick ? MIN(now - lastTick, 80) : 16);
  lastTick = now;
  ports_serve();
  while (clock < until && now_ms() - now < 14) clock = MIN(clock + MAX(jm_advance(game, clock, 20000), 1), until);
  ports_serve();
  decode_sounds_the_core_cannot();
  if (getenv("JASM_LOG")) { NSString *log = game_text(TEXT_LOG); if (log.length) fputs(log.UTF8String, stderr); }
  queue_sound();
  int frame = jm_state(game, STATE_FRAME);
  if (frame != shownFrame) {
    shownFrame = frame; jm_pixels(game, px.mutableBytes, px.length);
    CGDataProviderRef p = CGDataProviderCreateWithCFData((CFDataRef)[px copy]); CGColorSpaceRef c = CGColorSpaceCreateDeviceRGB();
    CGImageRef im = CGImageCreate(w, h, 8, 32, w * 4, c, kCGBitmapByteOrder32Little | kCGImageAlphaNoneSkipFirst, p, NULL, false, kCGRenderingIntentDefault);
    self.layer.contents = (__bridge id)im;
    CGImageRelease(im); CGColorSpaceRelease(c); CGDataProviderRelease(p);
  }
  if (jm_state(game, STATE_SAVES_CHANGED)) [self writeSaves];
  NSString *fault = game_text(TEXT_FAULT);
  if (fault.length) { fprintf(stderr, "%s\n", fault.UTF8String); [NSApp terminate:nil]; }
  if (jm_state(game, STATE_ENDED)) [NSApp terminate:nil];
}
- (void)writeSaves {
  uint32_t n = jm_save(game, NULL, 0); NSMutableData *d = [NSMutableData dataWithLength:n];
  jm_save(game, d.mutableBytes, n); [d writeToURL:saves atomically:YES];
}
- (BOOL)acceptsFirstResponder { return YES; }
- (void)press:(NSEvent *)e down:(enum KeyEvent)down {
  if (e.isARepeat) return;
  unichar c = e.charactersIgnoringModifiers.length ? [e.charactersIgnoringModifiers.lowercaseString characterAtIndex:0] : 0;
  int key = c == NSUpArrowFunctionKey ? KEY_UP : c == NSDownArrowFunctionKey ? KEY_DOWN : c == NSLeftArrowFunctionKey ? KEY_LEFT : c == NSRightArrowFunctionKey ? KEY_RIGHT
        : c == '\r' || c == ' ' ? KEY_FIRE : c == 'q' ? KEY_SOFT_LEFT : c == 'e' ? KEY_SOFT_RIGHT : c == BACKSPACE ? KEY_CLEAR : c == '-' ? '*' : c == '=' ? '#' : c >= '0' && c <= '9' ? c : 0;
  bool isCharacter = c >= ' ' && c < BACKSPACE;
  if (jm_state(game, STATE_TEXT_ENTRY) && isCharacter) {
    if (down) jm_key(game, [e.characters characterAtIndex:0], CHARACTER_TYPED);
    return;
  }
  if (key) jm_key(game, key, down);
}
- (void)keyDown:(NSEvent *)e { [self press:e down:KEY_PRESSED]; }
- (void)keyUp:(NSEvent *)e { [self press:e down:KEY_RELEASED]; }
- (void)touch:(NSEvent *)e what:(enum PointerEvent)what {
  NSPoint p = [self convertPoint:e.locationInWindow fromView:nil]; NSSize view = self.bounds.size;
  double scale = MIN(view.width / w, view.height / h);
  jm_pointer(game, (p.x - (view.width - w * scale) / 2) / scale, h - (p.y - (view.height - h * scale) / 2) / scale, what);
}
- (void)mouseDown:(NSEvent *)e { [self touch:e what:POINTER_PRESSED]; }
- (void)mouseUp:(NSEvent *)e { [self touch:e what:POINTER_RELEASED]; }
- (void)mouseDragged:(NSEvent *)e { [self touch:e what:POINTER_DRAGGED]; }
@end

@interface QuitWithWindow : NSObject <NSApplicationDelegate>
@end
@implementation QuitWithWindow
- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication *)a { return YES; }
@end

int main(int argc, char **argv) {
  @autoreleasepool {
    NSData *jar = argc > 1 ? [NSData dataWithContentsOfFile:@(argv[1])] : nil;
    if (!jar) { fprintf(stderr, "usage: jasm-mac GAME.jar [240x320] [GAME.jad]\n"
      "keys: arrows, Return to fire, Q and E for the soft keys, digits, - for * and = for #\n"
      "JASM_LOG=1 prints what the game writes to its log\n"); return 1; }
    NSData *attributes = argc > 3 ? [NSData dataWithContentsOfFile:@(argv[3])] : nil;
    char size[32] = ""; int w = 240, h = 320;
    jm_probe(jar.bytes, jar.length, PROBE_SCREEN_SIZE, (uint8_t *)size, sizeof size - 1);
    if (argc <= 2 || sscanf(argv[2], "%dx%d", &w, &h) != 2) sscanf(size, "%dx%d", &w, &h);
    NSString *name = [[@(argv[1]) lastPathComponent] stringByDeletingPathExtension];
    NSURL *dir = [[NSFileManager.defaultManager URLsForDirectory:NSApplicationSupportDirectory inDomains:NSUserDomainMask][0] URLByAppendingPathComponent:@"Bloody Jasm"];
    [NSFileManager.defaultManager createDirectoryAtURL:dir withIntermediateDirectories:YES attributes:nil error:nil];
    [NSApplication sharedApplication]; NSApp.activationPolicy = NSApplicationActivationPolicyRegular;
    QuitWithWindow *quit = [QuitWithWindow new]; NSApp.delegate = quit;
    Phone *phone = [[Phone alloc] initWithGame:jar size:NSMakeSize(w, h) saves:[dir URLByAppendingPathComponent:[name stringByAppendingString:@".rms"]] attrs:attributes name:name];
    NSWindow *win = [[NSWindow alloc] initWithContentRect:phone.frame styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskClosable | NSWindowStyleMaskMiniaturizable | NSWindowStyleMaskResizable backing:NSBackingStoreBuffered defer:NO];
    win.title = game_text(TEXT_TITLE).length ? game_text(TEXT_TITLE) : name; win.contentView = phone; win.contentAspectRatio = phone.frame.size; [win center];
    [win makeKeyAndOrderFront:nil]; [win makeFirstResponder:phone]; [NSApp activateIgnoringOtherApps:YES];
    [NSApp run];
  }
  return 0;
}
