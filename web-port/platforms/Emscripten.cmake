add_executable(RetroEngine \${RETRO_FILES})
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(COMPILE_OGG TRUE)
set(COMPILE_VORBIS TRUE)
set(COMPILE_THEORA TRUE)
target_compile_options(RetroEngine PRIVATE
  -O2
  -fexceptions
  "-sUSE_SDL=2"
)
target_link_options(RetroEngine PRIVATE
  -O2
  -fexceptions
  "-sUSE_SDL=2"
  "-sALLOW_MEMORY_GROWTH=1"
  "-sINITIAL_MEMORY=268435456"
  "-sMAXIMUM_MEMORY=2147483648"
  "-sSTACK_SIZE=5242880"
  "-sFORCE_FILESYSTEM=1"
  "-sEXPORTED_RUNTIME_METHODS=FS,ccall,cwrap"
  "-sEXIT_RUNTIME=0"
  "-sENVIRONMENT=web"
)
set_target_properties(RetroEngine PROPERTIES OUTPUT_NAME "sonic-cd" SUFFIX ".html")
