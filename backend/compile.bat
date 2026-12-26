@echo off
REM Build the updated stats DLL for 64-bit Python. Prefers w64devkit over old 32-bit MinGW.
set "GCC=gcc"
if exist "%LOCALAPPDATA%\MemPoolTools\w64devkit\bin\gcc.exe" (
  set "GCC=%LOCALAPPDATA%\MemPoolTools\w64devkit\bin\gcc.exe"
)
"%GCC%" -dumpmachine
"%GCC%" -std=c11 -Wall -Wextra -shared -O2 -o allocator_ff_stats.dll allocator.c
if errorlevel 1 exit /b 1
echo Built allocator_ff_stats.dll (variable-sized First-Fit allocator)
