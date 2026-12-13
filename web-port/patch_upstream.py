#!/usr/bin/env python3
from pathlib import Path
import shutil

root = Path("upstream")
header = root / "RSDKv3" / "RetroEngine.hpp"
engine = root / "RSDKv3" / "RetroEngine.cpp"

h = header.read_text()
if "RETRO_WEB (10)" not in h:
    h = h.replace("#define RETRO_LINUX (9)", "#define RETRO_LINUX (9)\n#define RETRO_WEB (10)")
if "#elif defined __EMSCRIPTEN__" not in h:
    h = h.replace(
        "#elif defined __linux__\n#define RETRO_PLATFORM (RETRO_LINUX)",
        "#elif defined __EMSCRIPTEN__\n#define RETRO_PLATFORM (RETRO_WEB)\n#elif defined __linux__\n#define RETRO_PLATFORM (RETRO_LINUX)"
    )
h = h.replace(
    "|| RETRO_PLATFORM == RETRO_ANDROID || RETRO_PLATFORM == RETRO_LINUX",
    "|| RETRO_PLATFORM == RETRO_ANDROID || RETRO_PLATFORM == RETRO_LINUX || RETRO_PLATFORM == RETRO_WEB"
)
h = h.replace(
    "#elif RETRO_PLATFORM == RETRO_LINUX\n#define RETRO_GAMEPLATFORMID (RETRO_STANDARD)",
    "#elif RETRO_PLATFORM == RETRO_LINUX || RETRO_PLATFORM == RETRO_WEB\n#define RETRO_GAMEPLATFORMID (RETRO_STANDARD)"
)
if "void RunFrame();" not in h:
    h = h.replace("    void Run();", "    void Run();\n    void RunFrame();\n    void Shutdown();")
header.write_text(h)

cpp = engine.read_text()
if "#include <emscripten.h>" not in cpp:
    cpp = cpp.replace('#include "RetroEngine.hpp"', '#include "RetroEngine.hpp"\n#ifdef __EMSCRIPTEN__\n#include <emscripten.h>\n#endif', 1)

start = cpp.find("void RetroEngine::Run()\n{")
if start < 0:
    raise SystemExit("Could not find RetroEngine::Run")
end = cpp.find("\n#if RETRO_USE_MOD_LOADER\nconst tinyxml2::XMLElement", start)
if end < 0:
    raise SystemExit("Could not find end marker after Run")
old = cpp[start:end]
loop_start = old.find("    while (running) {")
cleanup_start = old.find("\n    ReleaseAudioDevice();")
function_close = old.rfind("\n}")
if loop_start < 0 or cleanup_start < 0 or function_close < cleanup_start:
    raise SystemExit("Could not identify engine loop and cleanup")
body_start = loop_start + len("    while (running) {")
loop_close = old.rfind("\n    }", body_start, cleanup_start)
if loop_close < 0:
    raise SystemExit("Could not identify end of engine frame loop")
frame_body = old[body_start:loop_close]
cleanup_body = old[cleanup_start:function_close]
timing = """
#if !RETRO_USE_ORIGINAL_CODE
        if (!vsync) {
            curTicks = SDL_GetPerformanceCounter();
            if (curTicks < prevTicks + targetFreq)
                continue;
            prevTicks = curTicks;
        }
#endif
"""
frame_body = frame_body.replace(timing, "")
replacement = r'''
#ifdef __EMSCRIPTEN__
static void BrowserEngineFrame()
{
    if (Engine.running)
        Engine.RunFrame();
    if (!Engine.running) {
        Engine.Shutdown();
        emscripten_cancel_main_loop();
    }
}
#endif

void RetroEngine::RunFrame()
{
    if (!running)
        return;
#ifndef __EMSCRIPTEN__
    static unsigned long long targetFreq = SDL_GetPerformanceFrequency() / Engine.refreshRate;
    static unsigned long long curTicks = 0;
    static unsigned long long prevTicks = 0;
#if !RETRO_USE_ORIGINAL_CODE
    if (!vsync) {
        curTicks = SDL_GetPerformanceCounter();
        if (curTicks < prevTicks + targetFreq)
            return;
        prevTicks = curTicks;
    }
#endif
#endif
''' + frame_body + r'''
}

void RetroEngine::Shutdown()
{''' + cleanup_body + r'''
}

void RetroEngine::Run()
{
#ifdef __EMSCRIPTEN__
    emscripten_set_main_loop(BrowserEngineFrame, 0, 1);
#else
    while (running)
        RunFrame();
    Shutdown();
#endif
}
'''
cpp = cpp[:start] + replacement + cpp[end:]
engine.write_text(cpp)

# CMakeLists.txt resolves platforms/<PLATFORM>.cmake relative to upstream.
platform_src = Path("web-port/platforms/Emscripten.cmake")
platform_dst = root / "platforms" / "Emscripten.cmake"
platform_dst.parent.mkdir(parents=True, exist_ok=True)
shutil.copyfile(platform_src, platform_dst)
print("Applied Emscripten platform, browser frame loop, and CMake platform file.")
