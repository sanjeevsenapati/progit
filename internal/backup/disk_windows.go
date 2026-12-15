//go:build windows

package backup

import (
	"syscall"
	"unsafe"
)

var (
	kernel32DLL        = syscall.NewLazyDLL("kernel32.dll")
	procGetDiskFreeExW = kernel32DLL.NewProc("GetDiskFreeSpaceExW")
)

func fsSpace(path string) (totalBytes, freeBytes int64) {
	target := resolveExistingDir(path)
	ptr, err := syscall.UTF16PtrFromString(target)
	if err != nil {
		return 0, 0
	}
	var freeAvailable, total, totalFree uint64
	r1, _, _ := procGetDiskFreeExW.Call(
		uintptr(unsafe.Pointer(ptr)),
		uintptr(unsafe.Pointer(&freeAvailable)),
		uintptr(unsafe.Pointer(&total)),
		uintptr(unsafe.Pointer(&totalFree)),
	)
	if r1 == 0 {
		return 0, 0
	}
	return int64(total), int64(freeAvailable)
}
