        document.addEventListener('DOMContentLoaded', () => {
            // Apply exclusively to the Top Main Hub Navigation Bar to preserve perfect global arrows
            const scrollContainers = document.querySelectorAll('.tabs');
            
            scrollContainers.forEach(el => {
                
                // Wrap to inject the floating arrows cleanly
                const wrapper = document.createElement('div');
                wrapper.className = 'nav-tabs-wrapper';
                
                el.parentNode.insertBefore(wrapper, el);
                wrapper.appendChild(el);
                
                // Left overlay container (ignores mouse)
                const leftContainer = document.createElement('div');
                leftContainer.style.cssText = 'position: absolute; left: 0; top: 0; bottom: 0; width: 40px; pointer-events: none; z-index: 50; display: flex; flex-direction: column; align-items: flex-start; justify-content: center; transition: opacity 0.3s ease; opacity: 0; background: linear-gradient(to right, rgba(45, 212, 191, 0.5) 0%, transparent 100%);';
                
                // Right overlay container
                const rightContainer = document.createElement('div');
                rightContainer.style.cssText = 'position: absolute; right: 0; top: 0; bottom: 0; width: 40px; pointer-events: none; z-index: 50; display: flex; flex-direction: column; align-items: flex-end; justify-content: center; transition: opacity 0.3s ease; opacity: 0; background: linear-gradient(to left, rgba(45, 212, 191, 0.5) 0%, transparent 100%);';
                
                // Define the physical arrow UI (Matches global .nav-zone swiping arrows)
                const arrowStyle = 'background: transparent; border: none; outline: none; margin: 0; line-height: 1; color: #2dd4bf !important; font-size: 32px !important; min-width: unset !important; min-height: unset !important; font-weight: 900 !important; font-family: inherit !important; font-style: normal !important; pointer-events: auto !important; cursor: pointer !important; display: flex !important; align-items: center !important; justify-content: center !important; padding: 0 10px !important; text-shadow: 0 0 15px rgba(45, 212, 191, 0.6) !important; z-index: 100 !important;';
                
                // Left Clickable Arrow
                const leftArrow = document.createElement('div');
                leftArrow.innerHTML = window.safeHTML('<i>‹</i>');
                leftArrow.style.cssText = arrowStyle;
                leftArrow.onclick = (e) => { e.preventDefault(); el.scrollBy({ left: -250, behavior: 'smooth' }); };
                leftContainer.appendChild(leftArrow);
                
                // Right Clickable Arrow
                const rightArrow = document.createElement('div');
                rightArrow.innerHTML = window.safeHTML('<i>›</i>');
                rightArrow.style.cssText = arrowStyle;
                rightArrow.onclick = (e) => { e.preventDefault(); el.scrollBy({ left: 250, behavior: 'smooth' }); };
                rightContainer.appendChild(rightArrow);
                
                wrapper.appendChild(leftContainer);
                wrapper.appendChild(rightContainer);

                const updateArrows = () => {
                    const maxScroll = el.scrollWidth - el.clientWidth;
                    if (maxScroll <= 5) {
                        leftContainer.style.opacity = '0';
                        rightContainer.style.opacity = '0';
                        leftArrow.style.pointerEvents = 'none';
                        rightArrow.style.pointerEvents = 'none';
                        return;
                    }
                    const atLeft = el.scrollLeft <= 5;
                    const atRight = el.scrollLeft >= maxScroll - 5;
                    
                    leftContainer.style.opacity = atLeft ? '0' : '1';
                    rightContainer.style.opacity = atRight ? '0' : '1';
                    leftArrow.style.pointerEvents = atLeft ? 'none' : 'auto';
                    rightArrow.style.pointerEvents = atRight ? 'none' : 'auto';
                };
                
                setTimeout(() => {
                    updateArrows();
                    el.addEventListener('scroll', updateArrows, { passive: true });
                    window.addEventListener('resize', updateArrows, { passive: true });
                }, 200);
                
                // Native Desktop Mouse Drag-to-Scroll Implementation
                let isDown = false;
                let startX;
                let initScrollLeft;

                el.addEventListener('mousedown', (e) => {
                    // Prevent default to stop text selection/ghosting during drag
                    if(e.target.tagName !== 'BUTTON') e.preventDefault(); 
                    isDown = true;
                    el.style.cursor = 'grabbing';
                    startX = e.pageX - el.offsetLeft;
                    initScrollLeft = el.scrollLeft;
                });
                
                el.addEventListener('mouseleave', () => {
                    isDown = false;
                    el.style.cursor = '';
                });
                
                el.addEventListener('mouseup', () => {
                    isDown = false;
                    el.style.cursor = '';
                });
                
                el.addEventListener('mousemove', (e) => {
                    if (!isDown) return;
                    e.preventDefault();
                    const x = e.pageX - el.offsetLeft;
                    const walk = (x - startX) * 1.5; // Smooth 1.5x drag multiplier
                    el.scrollLeft = initScrollLeft - walk;
                });
            });
        });
