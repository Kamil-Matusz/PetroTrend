package com.petrotrend.PetroTrend.repositories;

import com.petrotrend.PetroTrend.TestcontainersConfiguration;
import com.petrotrend.PetroTrend.config.JdbcConfig;
import com.petrotrend.PetroTrend.dto.FuelPriceFilter;
import com.petrotrend.PetroTrend.entities.FuelPrice;
import com.petrotrend.PetroTrend.enums.Currency;
import com.petrotrend.PetroTrend.enums.FuelSymbol;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jdbc.test.autoconfigure.DataJdbcTest;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;
import org.springframework.context.annotation.Import;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import static com.petrotrend.PetroTrend.enums.Currency.EUR;
import static com.petrotrend.PetroTrend.enums.Currency.PLN;
import static com.petrotrend.PetroTrend.enums.FuelSymbol.LPG;
import static com.petrotrend.PetroTrend.enums.FuelSymbol.ON;
import static com.petrotrend.PetroTrend.enums.FuelSymbol.PB95;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

@DataJdbcTest
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
@Import({TestcontainersConfiguration.class, JdbcConfig.class})
class FuelPriceRepositoryTest {

    private static final LocalDate AUG_1 = LocalDate.of(2026, 8, 1);
    private static final LocalDate AUG_15 = LocalDate.of(2026, 8, 15);
    private static final LocalDate AUG_31 = LocalDate.of(2026, 8, 31);
    private static final LocalDate SEP_1 = LocalDate.of(2026, 9, 1);

    @Autowired
    private FuelPriceRepository fuelPriceRepository;

    private static FuelPrice reading(final FuelSymbol fuelSymbol, final Currency currency, final String price,
                                     final LocalDate date) {
        return FuelPrice.builder()
                .fuelSymbol(fuelSymbol)
                .currency(currency)
                .price(new BigDecimal(price))
                .date(date)
                .source("test")
                .build();
    }

    private void seedSearchReadings() {
        fuelPriceRepository.saveAll(List.of(
                reading(ON, PLN, "6.10", AUG_1),
                reading(ON, PLN, "6.20", AUG_31),
                reading(ON, PLN, "6.30", SEP_1),
                reading(ON, EUR, "1.50", AUG_15),
                reading(PB95, PLN, "6.40", AUG_15)));
    }

    private static List<LocalDate> datesOf(final List<FuelPrice> readings) {
        return readings.stream().map(FuelPrice::getDate).toList();
    }

    @Test
    void searchAppliesEveryFilterWithInclusiveDateBounds() {
        //given
        seedSearchReadings();

        //when
        final Page<FuelPrice> page = fuelPriceRepository.search(new FuelPriceFilter(ON, PLN, AUG_1, AUG_31),
                PageRequest.of(0, 20, Sort.by(Sort.Direction.DESC, "date")));

        //then
        assertThat(datesOf(page.getContent())).containsExactly(AUG_31, AUG_1);
        assertThat(page.getTotalElements()).isEqualTo(2);
    }

    @Test
    void emptyFilterReturnsEveryRow() {
        //given
        seedSearchReadings();

        //when
        final Page<FuelPrice> page = fuelPriceRepository.search(new FuelPriceFilter(null, null, null, null),
                PageRequest.of(0, 20));

        //then
        assertThat(page.getTotalElements()).isEqualTo(5);
    }

    @Test
    void openEndedRangeUsesSingleBound() {
        //given
        seedSearchReadings();

        //when
        final Page<FuelPrice> page = fuelPriceRepository.search(new FuelPriceFilter(null, null, AUG_31, null),
                PageRequest.of(0, 20));

        //then
        assertThat(datesOf(page.getContent())).containsExactlyInAnyOrder(AUG_31, SEP_1);
    }

    @Test
    void pageableAppliesOffsetLimitAndSort() {
        //given
        fuelPriceRepository.saveAll(List.of(
                reading(ON, PLN, "6.10", AUG_1),
                reading(ON, PLN, "6.20", AUG_1.plusDays(1)),
                reading(ON, PLN, "6.30", AUG_1.plusDays(2)),
                reading(ON, PLN, "6.40", AUG_1.plusDays(3)),
                reading(ON, PLN, "6.50", AUG_1.plusDays(4))));

        //when
        final Page<FuelPrice> page = fuelPriceRepository.search(new FuelPriceFilter(null, null, null, null),
                PageRequest.of(1, 2, Sort.by(Sort.Direction.DESC, "price")));

        //then
        assertThat(page.getContent()).extracting(FuelPrice::getPrice)
                .usingElementComparator(BigDecimal::compareTo)
                .containsExactly(new BigDecimal("6.30"), new BigDecimal("6.20"));
        assertThat(page.getTotalElements()).isEqualTo(5);
    }

    @Test
    void pagingThroughReadingsWithEqualSortKeysReturnsEachReadingExactlyOnce() {
        //given
        final List<FuelPrice> samePrice = new ArrayList<>();
        for (int day = 0; day < 10; day++) {
            for (final FuelSymbol fuelSymbol : FuelSymbol.values()) {
                for (final Currency currency : Currency.values()) {
                    samePrice.add(reading(fuelSymbol, currency, "6.00", AUG_1.plusDays(day)));
                }
            }
        }
        fuelPriceRepository.saveAll(samePrice);

        //when
        final List<UUID> seen = new ArrayList<>();
        for (int page = 0; page < 6; page++) {
            fuelPriceRepository.search(new FuelPriceFilter(null, null, null, null),
                            PageRequest.of(page, 20, Sort.by(Sort.Direction.DESC, "price")))
                    .forEach(fuelPrice -> seen.add(fuelPrice.getId()));
        }

        //then
        assertThat(seen).doesNotHaveDuplicates().hasSize(120);
    }

    @Test
    void latestPerFuelReturnsNewestDayPerFuelAndCurrencySortedByFuelThenCurrency() {
        //given
        fuelPriceRepository.saveAll(List.of(
                reading(ON, PLN, "6.10", AUG_1),
                reading(ON, PLN, "6.30", SEP_1),
                reading(ON, EUR, "1.50", AUG_15),
                reading(PB95, PLN, "6.40", AUG_15),
                reading(LPG, PLN, "3.10", SEP_1)));

        //when
        final List<FuelPrice> latest = fuelPriceRepository.findLatestPerFuel(Set.of(ON, PB95));

        //then
        assertThat(latest).extracting(FuelPrice::getFuelSymbol, FuelPrice::getCurrency, FuelPrice::getDate)
                .containsExactly(
                        tuple(ON, EUR, AUG_15),
                        tuple(ON, PLN, SEP_1),
                        tuple(PB95, PLN, AUG_15));
    }

    @Test
    void findInDateRangeIsInclusiveAndNewestFirst() {
        //given
        seedSearchReadings();

        //when
        final List<FuelPrice> readings = fuelPriceRepository.findInDateRange(AUG_1, AUG_31);

        //then
        assertThat(datesOf(readings)).containsExactly(AUG_31, AUG_15, AUG_15, AUG_1);
    }

    @Test
    void deleteInDateRangeRemovesOnlyRowsInsideBounds() {
        //given
        seedSearchReadings();

        //when
        fuelPriceRepository.deleteInDateRange(AUG_15, AUG_31);

        //then
        assertThat(datesOf(fuelPriceRepository.findAll())).containsExactlyInAnyOrder(AUG_1, SEP_1);
    }

    @Test
    void secondReadingForSameFuelCurrencyAndDayThrowsDuplicateKeyException() {
        //given
        fuelPriceRepository.save(reading(ON, PLN, "6.10", AUG_1));

        //when
        //then
        assertThatThrownBy(() -> fuelPriceRepository.save(reading(ON, PLN, "6.20", AUG_1)))
                .isInstanceOf(DuplicateKeyException.class);
    }

    @Test
    void saveAssignsIdAndCreatedAtAndUpdateKeepsThem() {
        //given
        final FuelPrice saved = fuelPriceRepository.save(reading(ON, PLN, "6.10", AUG_1));
        final UUID id = saved.getId();
        final FuelPrice loaded = fuelPriceRepository.findById(id).orElseThrow();
        final Instant createdAt = loaded.getCreatedAt();

        //when
        loaded.setPrice(new BigDecimal("7.00"));
        fuelPriceRepository.save(loaded);

        //then
        assertThat(id).isNotNull();
        assertThat(saved.getCreatedAt()).isNotNull();
        final FuelPrice updated = fuelPriceRepository.findById(id).orElseThrow();
        assertThat(updated.getCreatedAt()).isEqualTo(createdAt);
        assertThat(updated.getPrice()).isEqualByComparingTo("7.00");
        assertThat(fuelPriceRepository.count()).isEqualTo(1);
    }
}
